import dotenv from "dotenv";

dotenv.config();

// Falls back to SMTP_EMAIL so your verified Brevo sender is always used.
const FROM = process.env.SMTP_EMAIL_FROM || process.env.SMTP_EMAIL;
const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

// Converts "Name <email@domain.com>" or "email@domain.com" into Brevo's { name, email } object.
const parseAddress = (value) => {
    const trimmed = String(value).trim();
    const match = trimmed.match(/^(.*?)<([^>]+)>$/);
    if (match) {
        const name = match[1].trim().replace(/^["']|["']$/g, "");
        const email = match[2].trim();
        return name ? { name, email } : { email };
    }
    return { email: trimmed };
};

// Supports a single email string, comma-separated string, or array.
const parseRecipients = (to) => {
    const list = Array.isArray(to) ? to : String(to).split(",");
    return list
        .map((item) => String(item).trim())
        .filter(Boolean)
        .map(parseAddress);
};

const sendMail = async (to, subject, text, html, from = FROM) => {
    if (!to || !subject || !html) {
        console.error(
            "Invalid parameters: 'to', 'subject', and 'html' are required."
        );
        throw new Error("Invalid parameters for sending email.");
    }

    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) {
        console.error("BREVO_API_KEY is missing in environment variables.");
        throw new Error("Email service is not configured.");
    }

    const senderValue = from || FROM;
    if (!senderValue) {
        console.error("SMTP_EMAIL_FROM or SMTP_EMAIL is missing.");
        throw new Error("Email sender is not configured.");
    }

    // Construct the footer HTML
    html += `<br><br>
    <div style="border-top: 1px solid #ddd; padding-top: 20px; margin-top: 20px; font-family: Arial, sans-serif; color: #555;">
        <img src="https://raw.githubusercontent.com/rahoolsingh/Backend/refs/heads/master/public/assets/logo-white-border.png" alt="Logo" width="200" height="auto" style="display: block; margin: 0;">
        <p style="font-size: 16px; font-weight: bold; margin: 0;">Data Management by DRS Tech</p>
        <p style="font-size: 12px; margin: 5px 0;">&copy; ${new Date().getFullYear()} DRS Tech. All rights reserved.</p>
        
        <div style="margin-top: 20px; font-size: 12px; color: #777;">
            <h4 style="margin: 5px 0;">Terms and Conditions</h4>
            <p style="margin: 5px 0;">By using our services, you agree to comply with our <a href="#" style="color: #1a73e8; text-decoration: none;">Terms and Conditions</a>.</p>
            <p style="margin: 5px 0;">For any inquiries, please contact us at: <a href="mailto:" style="color: #1a73e8; text-decoration: none;">#</a></p>
        </div>

        <p style="font-size: 10px; margin-top: 10px; color: #999;">
            This email and any attachments may contain confidential information. If you are not the intended recipient, please notify the sender and delete this email. 
            <span style="font-size: 8px;">MID: ${Date.now()}</span>
        </p>
    </div>`;

    const payload = {
        sender: parseAddress(senderValue),
        to: parseRecipients(to),
        subject,
        htmlContent: html,
    };

    // Only include textContent when non-empty (Brevo rejects empty strings).
    if (text && String(text).trim()) {
        payload.textContent = String(text);
    }

    try {
        const response = await fetch(BREVO_API_URL, {
            method: "POST",
            headers: {
                accept: "application/json",
                "content-type": "application/json",
                "api-key": apiKey,
            },
            body: JSON.stringify(payload),
        });

        const responseText = await response.text();

        if (!response.ok) {
            console.error(
                `Brevo API error (${response.status}):`,
                responseText
            );
            throw new Error(`Brevo API returned status ${response.status}.`);
        }

        const data = responseText ? JSON.parse(responseText) : {};
        console.log("Message sent:", data.messageId);
        return data; // Includes { messageId } just like Nodemailer
    } catch (error) {
        console.error("Error sending email:", error);
        throw new Error("Failed to send email.");
    }
};

export default sendMail;