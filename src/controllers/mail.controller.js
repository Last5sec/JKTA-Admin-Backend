import { readFile } from "fs/promises";
import path from "path";
import dotenv from "dotenv";

dotenv.config();

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

// Kept for backward compatibility if any file imports resolveSmtpConfig.
const resolveSmtpConfig = () => {
    const port = parseInt(process.env.SMTP_PORT, 10) || 587;
    const secure =
        process.env.SMTP_SECURE !== undefined && process.env.SMTP_SECURE !== ""
            ? process.env.SMTP_SECURE === "true"
            : port === 465;

    return {
        host: process.env.SMTP_HOST,
        port,
        secure,
        auth: {
            user: process.env.SMTP_EMAIL,
            pass: process.env.SMTP_PASSWORD,
        },
    };
};

const senderAddress = () =>
    process.env.SMTP_EMAIL_FROM || process.env.SMTP_EMAIL;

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

const parseRecipients = (to) => {
    if (!to) return [];
    const list = Array.isArray(to) ? to : String(to).split(",");
    return list
        .map((item) => String(item).trim())
        .filter(Boolean)
        .map(parseAddress);
};

const sanitizeError = (error) => {
    if (!error) return "Unknown error";
    const parts = [error.code, error.command, error.responseCode, error.message]
        .filter(Boolean)
        .map(String);
    return parts.join(" | ") || "Unknown error";
};

const formatAttachments = async (attachments) => {
    if (!Array.isArray(attachments) || attachments.length === 0) {
        return undefined;
    }

    const formatted = [];
    for (const item of attachments) {
        if (!item) continue;

        if (item.content !== undefined && item.content !== null) {
            const content = Buffer.isBuffer(item.content)
                ? item.content.toString("base64")
                : item.encoding === "base64"
                    ? String(item.content)
                    : Buffer.from(String(item.content), item.encoding || "utf8").toString("base64");

            formatted.push({
                name: item.filename || "attachment",
                content,
            });
        } else if (item.path) {
            const fileName = item.filename || path.basename(item.path);
            if (/^https?:\/\//i.test(item.path)) {
                formatted.push({ name: fileName, url: item.path });
            } else {
                const fileBuffer = await readFile(item.path);
                formatted.push({
                    name: fileName,
                    content: fileBuffer.toString("base64"),
                });
            }
        }
    }

    return formatted.length > 0 ? formatted : undefined;
};

const sendMail = async (to, subject, text, html, attachments, from = senderAddress()) => {
    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) {
        const err = new Error("BREVO_API_KEY is missing in environment variables.");
        err.code = "MISSING_API_KEY";
        throw err;
    }

    const senderValue = from || senderAddress();
    if (!senderValue) {
        const err = new Error("SMTP_EMAIL_FROM or SMTP_EMAIL is missing.");
        err.code = "MISSING_SENDER";
        throw err;
    }

    const recipients = parseRecipients(to);
    if (!recipients.length) {
        const err = new Error("Recipient email address ('to') is required.");
        err.code = "MISSING_RECIPIENT";
        throw err;
    }

    const payload = {
        sender: parseAddress(senderValue),
        to: recipients,
        subject,
    };

    if (html && String(html).trim()) {
        payload.htmlContent = String(html);
    }
    if (text && String(text).trim()) {
        payload.textContent = String(text);
    }
    if (!payload.htmlContent && !payload.textContent) {
        const err = new Error("Either 'html' or 'text' email content is required.");
        err.code = "MISSING_CONTENT";
        throw err;
    }

    try {
        const brevoAttachments = await formatAttachments(attachments);
        if (brevoAttachments) {
            payload.attachment = brevoAttachments;
        }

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
            const err = new Error(`Brevo API error: ${responseText}`);
            err.responseCode = response.status;
            throw err;
        }

        const data = responseText ? JSON.parse(responseText) : {};
        console.log("Message sent:", data.messageId);
        return data; // Includes { messageId }
    } catch (error) {
        console.error("Error sending email:", sanitizeError(error));
        throw error;
    }
};

/**
 * Returns `{ sent, messageId, error }` instead of swallowing failures, so the
 * caller can persist delivery status and offer a safe retry.
 */
const sendWithAttachment = async (to, subject, text, html, filename, filePath) => {
    try {
        // Without a recipient, or without both attachment fields, send a plain
        // email (matches the previous optional-attachment behaviour).
        const attachments =
            filename && filePath
                ? [{ filename, path: filePath }]
                : undefined;

        const info = await sendMail(to, subject, text, html, attachments);
        console.log("Email sent successfully with attachment!");
        return { sent: true, messageId: info.messageId || null, error: null };
    } catch (error) {
        console.error("Failed to send email with attachment:", sanitizeError(error));
        return { sent: false, messageId: null, error: sanitizeError(error) };
    }
};

export { sendMail, sendWithAttachment, resolveSmtpConfig };