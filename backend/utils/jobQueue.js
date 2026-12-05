const Job = require("../models/Job");

/* Lightweight Asynchronous Background Job Queue - Moves slow tasks (PDF invoice generation, CSV exports, email - dispatch with retries, audit log writes) off the HTTP response - critical path without requiring an external Redis broker. */
class BackgroundQueue {
    constructor({ concurrency = 2 } = {}) {
        this.concurrency = concurrency;
        this.running = 0;
        this.pending = [];
        this.handlers = new Map();
        this.artifacts = new Map(); // jobId -> { buffer, filename, contentType, expiresAt }
    }

    /** Register a handler for a job type */
    register(type, handlerFn) {
        this.handlers.set(type, handlerFn);
    }

    /** Store downloadable binary/text artifact temporarily in memory (15 min TTL) */
    setArtifact(jobId, { buffer, filename, contentType }) {
        const ttl = 15 * 60 * 1000;
        this.artifacts.set(String(jobId), {
            buffer,
            filename,
            contentType,
            expiresAt: Date.now() + ttl
        });
        this._pruneArtifacts();
    }

    getArtifact(jobId) {
        this._pruneArtifacts();
        return this.artifacts.get(String(jobId)) || null;
    }

    _pruneArtifacts() {
        const now = Date.now();
        for (const [k, v] of this.artifacts.entries()) {
            if (v.expiresAt <= now) this.artifacts.delete(k);
        }
    }

    /**
     * Enqueue a tracked job (persisted in MongoDB Job collection)
     * Returns immediately so HTTP routes can reply with 202 Accepted + jobId.
     */
    async enqueue(type, payload = {}, options = {}) {
        const {
            ownerId = null,
            maxAttempts = 3,
            trackInDb = true
        } = options;

        let jobDoc = null;
        if (trackInDb) {
            jobDoc = await Job.create({
                type,
                payload,
                ownerId,
                maxAttempts,
                status: "queued",
                progress: 0
            });
        }

        const jobId = jobDoc ? String(jobDoc._id) : `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        this.pending.push({
            jobId,
            type,
            payload,
            maxAttempts,
            attempts: 0,
            trackInDb
        });

        setImmediate(() => this._drain());

        return {
            jobId,
            type,
            status: "queued"
        };
    }

    // Fire-and-forget lightweight background task
    enqueueLight(type, payload = {}) {
        const jobId = `light_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        this.pending.push({
            jobId,
            type,
            payload,
            maxAttempts: 2,
            attempts: 0,
            trackInDb: false
        });
        setImmediate(() => this._drain());
        return jobId;
    }

    _drain() {
        while (this.running < this.concurrency && this.pending.length > 0) {
            const item = this.pending.shift();
            this._execute(item);
        }
    }

    async _execute(item) {
        this.running++;
        const handler = this.handlers.get(item.type);

        if (!handler) {
            if (item.trackInDb) {
                await Job.findByIdAndUpdate(item.jobId, {
                    status: "failed",
                    error: `No handler registered for job type "${item.type}"`
                }).catch(() => {});
            }
            this.running--;
            this._drain();
            return;
        }

        item.attempts += 1;

        try {
            if (item.trackInDb) {
                await Job.findByIdAndUpdate(item.jobId, {
                    status: "processing",
                    attempts: item.attempts,
                    progress: 25
                }).catch(() => {});
            }

            const updateProgress = async (pct) => {
                if (item.trackInDb) {
                    await Job.findByIdAndUpdate(item.jobId, {
                        progress: Math.max(0, Math.min(99, pct))
                    }).catch(() => {});
                }
            };

            const result = await handler(item.payload, {
                jobId: item.jobId,
                updateProgress,
                setArtifact: (artifact) => this.setArtifact(item.jobId, artifact)
            });

            if (item.trackInDb) {
                await Job.findByIdAndUpdate(item.jobId, {
                    status: "completed",
                    progress: 100,
                    resultMeta: result || { ok: true }
                }).catch(() => {});
            }
        } catch (err) {
            console.error(`[Queue:${item.type}] Attempt ${item.attempts} failed:`, err.message || err);
            if (item.attempts < item.maxAttempts) {
                const backoffMs = item.attempts * 1500;
                setTimeout(() => {
                    this.pending.push(item);
                    this._drain();
                }, backoffMs);
            } else if (item.trackInDb) {
                await Job.findByIdAndUpdate(item.jobId, {
                    status: "failed",
                    error: err.message || "Job execution failed"
                }).catch(() => {});
            }
        } finally {
            this.running--;
            this._drain();
        }
    }

    stats() {
        return {
            running: this.running,
            queued: this.pending.length,
            concurrency: this.concurrency,
            cachedArtifacts: this.artifacts.size
        };
    }
}

const jobQueue = new BackgroundQueue({ concurrency: 2 });

module.exports = jobQueue;
