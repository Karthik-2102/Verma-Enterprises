const SHOP_CONTACT = {
    name: "Verma Enterprises",
    tagline: "Authorised Digital Seva & CSC Centre",
    address: "Dasarthapur Chowk, Mangalpur Road, West Champaran, Bihar — 845105",
    phone: "+91 95468 53220",
    telHref: "tel:+919546853220",
    waHref: "https://wa.me/919546853220",
    email: "vermaenterprises220@gmail.com",
    mailHref: "mailto:vermaenterprises220@gmail.com",
    website: "https://vermaenterprises.vercel.app/",
    logoUrl: process.env.SHOP_LOGO_URL || "https://vermaenterprises.vercel.app/logo.png"
};

function escapeHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/**
 * Branded HTML email for all 7-digit single-use OTPs (matches official shop & invoice branding).
 */
function buildOtpEmailHtml({ purpose = "general", otp, recipientName = "" }) {
    const meta = {
        "admin-login": {
            badge: "OWNER LOGIN VERIFICATION",
            title: "Owner Sign-In OTP Verification",
            lead: "Use this 7-digit one-time verification code to complete your Admin Console sign-in.",
            accent: "#6366F1"
        },
        "admin-forgot": {
            badge: "ADMIN PASSWORD RESET",
            title: "Reset Your Admin Password",
            lead: "Use this 7-digit verification code to reset your Verma Enterprises administrator password.",
            accent: "#0D9488"
        },
        "admin-profile": {
            badge: "ADMIN SECURITY UPDATE",
            title: "Confirm Password Change",
            lead: "Enter this 7-digit verification code in your Admin Profile to approve the password change.",
            accent: "#6366F1"
        },
        general: {
            badge: "ONE-TIME VERIFICATION",
            title: "Your Verification Code",
            lead: "Use this 7-digit one-time verification code to verify your identity with Verma Enterprises.",
            accent: "#0D9488"
        }
    }[purpose] || {
        badge: "ONE-TIME VERIFICATION",
        title: "Your Verification Code",
        lead: "Use this 7-digit one-time verification code to continue.",
        accent: "#0D9488"
    };

    const greeting = recipientName
        ? `Hello ${escapeHtml(recipientName)},`
        : "Hello,";

    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
</head>
<body style="margin:0;padding:24px 12px;background-color:#0B0E18;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#E2E8F0;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:540px;margin:0 auto;background-color:#111625;border:1px solid #1E293B;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:22px 26px;background:linear-gradient(135deg,#0B1120 0%,#131C31 100%);border-bottom:2px solid ${meta.accent};">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td width="56" valign="middle">
              <a href="${SHOP_CONTACT.website}" target="_blank" style="text-decoration:none;">
                <img src="${SHOP_CONTACT.logoUrl}" width="46" height="46" alt="Verma Enterprises Logo" style="display:block;border-radius:10px;background:#0F172A;border:1px solid #334155;">
              </a>
            </td>
            <td valign="middle" style="padding-left:12px;">
              <div style="font-size:18px;font-weight:800;color:#F8FAFC;letter-spacing:-0.01em;">${SHOP_CONTACT.name}</div>
              <div style="font-size:12px;color:#94A3B8;margin-top:2px;">${SHOP_CONTACT.tagline}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <tr>
      <td style="padding:26px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#1E293B;border:1px solid #334155;color:#5EEAD4;font-size:10px;font-weight:700;letter-spacing:0.08em;">
          ${meta.badge}
        </div>
        <h2 style="margin:14px 0 8px;font-size:20px;font-weight:800;color:#F8FAFC;">${meta.title}</h2>
        <p style="margin:0 0 8px;font-size:14px;line-height:1.55;color:#CBD5E1;">${greeting}</p>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.55;color:#CBD5E1;">${meta.lead}</p>

        <div style="background-color:#0B1020;border:1px dashed ${meta.accent};border-radius:12px;padding:18px 16px;text-align:center;margin:0 0 18px;">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;color:#94A3B8;text-transform:uppercase;margin-bottom:8px;">7-Digit Security Code</div>
          <div style="font-family:'Courier New',Consolas,monospace;font-size:34px;font-weight:800;letter-spacing:7px;color:#5EEAD4;">${escapeHtml(otp)}</div>
        </div>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#181F33;border-radius:10px;margin-bottom:16px;">
          <tr>
            <td style="padding:12px 14px;font-size:12.5px;line-height:1.5;color:#E2E8F0;">
              <strong style="color:#FBBF24;">Valid for 2 minutes · One-time use only.</strong><br>
              Once entered or expired, this code is permanently invalidated. Never share your OTP with anyone.
            </td>
          </tr>
        </table>

        <p style="margin:0;font-size:12px;line-height:1.5;color:#64748B;">
          If you did not request this verification, you can safely ignore this email — your account stays protected.
        </p>
      </td>
    </tr>

    <tr>
      <td style="padding:16px 26px;background-color:#0B1020;border-top:1px solid #1E293B;font-size:11.5px;line-height:1.6;color:#94A3B8;">
        <div style="font-weight:700;color:#E2E8F0;">${SHOP_CONTACT.name}</div>
        <div>${SHOP_CONTACT.address}</div>
        <div style="margin-top:4px;">
          <a href="${SHOP_CONTACT.telHref}" style="color:#5EEAD4;text-decoration:none;">${SHOP_CONTACT.phone}</a>
          &nbsp;·&nbsp;
          <a href="${SHOP_CONTACT.mailHref}" style="color:#5EEAD4;text-decoration:none;">${SHOP_CONTACT.email}</a>
          &nbsp;·&nbsp;
          <a href="${SHOP_CONTACT.website}" style="color:#5EEAD4;text-decoration:none;">vermaenterprises.vercel.app</a>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

module.exports = {
    SHOP_CONTACT,
    buildOtpEmailHtml
};
