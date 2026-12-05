require("dotenv").config();

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const cors = require("cors");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const https = require("https");

const app = express();
const server = http.createServer(app);

const allowedOrigins = [
    "https://chikamsoprosper.github.io",
    "https://cp-chat.onrender.com",
    "http://localhost:3000"
];

app.use(cors({
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    allowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-Telegram-Bot-Api-Secret-Token"
    ]
}));

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "..")));

const io = new Server(server, {
    cors: {
        origin: allowedOrigins,
        methods: ["GET", "POST"]
    }
});

// =====================================
// DATABASE MODELS
// =====================================

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    phone: {
        type: String,
        required: true,
        trim: true
    },
    email: {
        type: String,
        trim: true,
        lowercase: true,
        sparse: true,
        unique: true
    },
    telegramChatId: {
        type: String,
        default: null
    },
    referralCode: {
        type: String,
        unique: true,
        sparse: true,
        uppercase: true,
        trim: true
    },
    referredBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    verified: {
        type: Boolean,
        default: true
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

const User = mongoose.model("User", userSchema);

const messageSchema = new mongoose.Schema({
    sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    recipient: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    text: {
        type: String,
        required: true,
        maxlength: 5000
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    read: {
        type: Boolean,
        default: false
    }
});

messageSchema.index({
    sender: 1,
    recipient: 1,
    createdAt: 1
});

const Message = mongoose.model("Message", messageSchema);

const otpSchema = new mongoose.Schema({
    phone: {
        type: String,
        required: true
    },
    email: {
        type: String,
        default: ""
    },
    name: {
        type: String,
        default: ""
    },
    purpose: {
        type: String,
        enum: ["signup", "login"],
        required: true
    },
    method: {
        type: String,
        enum: ["email", "telegram"],
        required: true
    },
    codeHash: {
        type: String,
        required: true
    },
    referredBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null
    },
    telegramLinkTokenHash: {
        type: String,
        default: null
    },
    telegramLinked: {
        type: Boolean,
        default: false
    },
    telegramChatId: {
        type: String,
        default: null
    },
    expiresAt: {
        type: Date,
        required: true
    },
    attempts: {
        type: Number,
        default: 0
    },
    lastSentAt: {
        type: Date,
        default: Date.now
    }
});

otpSchema.index(
    { phone: 1, purpose: 1 },
    { unique: true }
);

otpSchema.index(
    { expiresAt: 1 },
    { expireAfterSeconds: 0 }
);

const OTP = mongoose.model("OTP", otpSchema);

// =====================================
// GENERAL HELPERS
// =====================================

function normalizePhone(value) {
    return String(value || "").replace(/\D/g, "");
}

function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
}

function hashValue(value) {
    return crypto
        .createHash("sha256")
        .update(value)
        .digest("hex");
}

async function generateReferralCode() {
    for (let attempt = 0; attempt < 10; attempt++) {
        const code = crypto
            .randomBytes(6)
            .toString("hex")
            .toUpperCase();

        const exists = await User.exists({
            referralCode: code
        });

        if (!exists) {
            return code;
        }
    }

    throw new Error("Could not generate an invitation code.");
}

async function ensureReferralCode(user) {
    if (user.referralCode) {
        return user.referralCode;
    }

    for (let attempt = 0; attempt < 5; attempt++) {
        const code = await generateReferralCode();

        try {
            user.referralCode = code;
            await user.save();
            return code;
        } catch (error) {
            if (error.code !== 11000) {
                throw error;
            }

            user.referralCode = undefined;
        }
    }

    throw new Error("Could not create your invitation code.");
}

function createToken(user) {
    return jwt.sign(
        { userId: user._id.toString() },
        process.env.JWT_SECRET,
        { expiresIn: "7d" }
    );
}

function authenticateToken(req, res, next) {
    const header = req.headers.authorization;

    if (!header || !header.startsWith("Bearer ")) {
        return res.status(401).json({
            message: "Please log in first."
        });
    }

    try {
        const token = header.split(" ")[1];

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        req.userId = decoded.userId;
        next();

    } catch (error) {
        return res.status(401).json({
            message: "Your login session has expired. Please log in again."
        });
    }
}

async function findUserByPhone(phone) {
    return User.findOne({
        phone: normalizePhone(phone)
    });
}

async function findUserByEmail(email) {
    return User.findOne({
        email: normalizeEmail(email)
    });
}

function makeTelegramLink(token) {
    const username = String(
        process.env.TELEGRAM_BOT_USERNAME || "ChatoraOfficialBot"
    ).replace(/^@/, "");

    return `https://t.me/${username}?start=${token}`;
}

// =====================================
// HTTPS REQUEST HELPER
// =====================================

function httpsPost(url, data, headers = {}) {
    return new Promise((resolve, reject) => {
        const parsedUrl = new URL(url);
        const body = JSON.stringify(data);

        const request = https.request({
            hostname: parsedUrl.hostname,
            path: parsedUrl.pathname + parsedUrl.search,
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(body),
                ...headers
            }
        }, response => {
            let responseBody = "";

            response.on("data", chunk => {
                responseBody += chunk;
            });

            response.on("end", () => {
                let result;

                try {
                    result = JSON.parse(responseBody);
                } catch (error) {
                    return reject(
                        new Error("Invalid response from external service.")
                    );
                }

                if (
                    response.statusCode < 200 ||
                    response.statusCode >= 300
                ) {
                    return reject(
                        new Error(
                            result.message ||
                            result.description ||
                            "External service request failed."
                        )
                    );
                }

                resolve(result);
            });
        });

        request.on("error", reject);
        request.write(body);
        request.end();
    });
}

// =====================================
// BREVO EMAIL OTP
// =====================================

async function sendEmailOtp(email, code, purpose) {
    if (
        !process.env.BREVO_API_KEY ||
        !process.env.BREVO_SENDER_EMAIL
    ) {
        throw new Error("Email delivery is not configured on the server.");
    }

    const senderName =
        process.env.BREVO_SENDER_NAME || "Chatora";

    const subject = purpose === "signup"
        ? "Verify your Chatora account"
        : "Your Chatora login code";

    const htmlContent = `
        <div style="font-family:Arial,sans-serif;max-width:500px;margin:auto;padding:25px;">
            <h2 style="color:#16834a;">Chatora</h2>
            <p>Your Chatora verification code is:</p>
            <h1 style="letter-spacing:8px;color:#16834a;">${code}</h1>
            <p>This code expires in 5 minutes.</p>
            <p>If you did not request this code, you can ignore this email.</p>
        </div>
    `;

    return httpsPost(
        "https://api.brevo.com/v3/smtp/email",
        {
            sender: {
                name: senderName,
                email: process.env.BREVO_SENDER_EMAIL
            },
            to: [{ email }],
            subject,
            htmlContent
        },
        {
            "api-key": process.env.BREVO_API_KEY
        }
    );
}

// =====================================
// TELEGRAM BOT HELPERS
// =====================================

async function telegramRequest(method, data) {
    if (!process.env.TELEGRAM_BOT_TOKEN) {
        throw new Error("Telegram bot is not configured.");
    }

    const url =
        "https://api.telegram.org/bot" +
        process.env.TELEGRAM_BOT_TOKEN +
        "/" +
        method;

    const result = await httpsPost(url, data);

    if (!result.ok) {
        throw new Error(
            result.description || "Telegram request failed."
        );
    }

    return result.result;
}

async function sendTelegramMessage(chatId, text) {
    return telegramRequest("sendMessage", {
        chat_id: chatId,
        text
    });
}

// =====================================
// OTP CREATION
// =====================================

async function createOtpChallenge({
    phone,
    email,
    name,
    purpose,
    method,
    referredBy = null
}) {
    const existing = await OTP.findOne({
        phone,
        purpose
    });

    if (
        existing &&
        Date.now() - existing.lastSentAt.getTime() < 60000
    ) {
        throw new Error(
            "Please wait 60 seconds before requesting another code."
        );
    }

    const code = crypto
        .randomInt(100000, 1000000)
        .toString();

    const codeHash = await bcrypt.hash(code, 10);

    const challengeData = {
        phone,
        email: email || "",
        name: name || "",
        purpose,
        method,
        codeHash,
        referredBy: purpose === "signup" ? referredBy : null,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        attempts: 0,
        lastSentAt: new Date(),
        telegramLinked: false,
        telegramChatId: null,
        telegramLinkTokenHash: null
    };

    if (method === "telegram" && purpose === "signup") {
        const linkToken = crypto
            .randomBytes(24)
            .toString("hex");

        challengeData.telegramLinkTokenHash =
            hashValue(linkToken);

        await OTP.findOneAndUpdate(
            { phone, purpose },
            challengeData,
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        return {
            code,
            telegramLink: makeTelegramLink(linkToken)
        };
    }

    const challenge = await OTP.findOneAndUpdate(
        { phone, purpose },
        challengeData,
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return {
        code,
        challenge
    };
}

// =====================================
// OTP DELIVERY
// =====================================

async function deliverOtp(challenge, code, user) {
    if (challenge.method === "email") {
        await sendEmailOtp(
            challenge.email || user.email,
            code,
            challenge.purpose
        );

        return;
    }

    if (challenge.method === "telegram") {
        const chatId =
            challenge.telegramChatId ||
            (user && user.telegramChatId);

        if (!chatId) {
            throw new Error(
                "Your Chatora account is not linked to Telegram. Contact support to link it."
            );
        }

        await sendTelegramMessage(
            chatId,
            "Your Chatora verification code is: " +
            code +
            "\n\nIt expires in 5 minutes. Do not share this code with anyone."
        );

        challenge.telegramChatId = String(chatId);
        challenge.telegramLinked = true;
        await challenge.save();

        return;
    }

    throw new Error("Unsupported OTP delivery method.");
}

// =====================================
// OTP VERIFICATION
// =====================================

async function verifyOtp(phone, code, purpose) {
    const challenge = await OTP.findOne({
        phone,
        purpose
    });

    if (!challenge) {
        return {
            error: "No active verification request was found. Request a new code."
        };
    }

    if (challenge.expiresAt.getTime() < Date.now()) {
        await OTP.deleteOne({ _id: challenge._id });

        return {
            error: "Your verification code has expired. Request a new one."
        };
    }

    if (challenge.attempts >= 5) {
        await OTP.deleteOne({ _id: challenge._id });

        return {
            error: "Too many incorrect attempts. Request a new code."
        };
    }

    if (
        challenge.method === "telegram" &&
        !challenge.telegramLinked
    ) {
        return {
            error: "Open the Chatora Telegram bot and press Start before entering your code."
        };
    }

    const matches = await bcrypt.compare(
        code,
        challenge.codeHash
    );

    if (!matches) {
        challenge.attempts += 1;
        await challenge.save();

        return {
            error: "Incorrect verification code."
        };
    }

    return { challenge };
}

// =====================================
// HOME
// =====================================

app.get("/", (req, res) => {
    res.sendFile(
        path.join(__dirname, "..", "index.html")
    );
});

// =====================================
// INVITATION LINK REDIRECT
// =====================================

app.get("/invite/:code", async (req, res) => {
    try {
        const code = String(req.params.code || "")
            .trim()
            .toUpperCase();

        if (!/^[A-F0-9]{12}$/.test(code)) {
            return res.status(404).send("This Chatora invitation is invalid.");
        }

        const inviter = await User.findOne({
            referralCode: code,
            verified: true
        });

        if (!inviter) {
            return res.status(404).send(
                "This Chatora invitation link is invalid or no longer available."
            );
        }

        return res.redirect(
            "/signup.html?ref=" + encodeURIComponent(code)
        );

    } catch (error) {
        console.error("Invitation redirect error:", error);

        return res.status(500).send(
            "Unable to open this Chatora invitation."
        );
    }
});

// =====================================
// GET PERSONAL INVITATION LINK
// =====================================

app.get("/me/invite", authenticateToken, async (req, res) => {
    try {
        const user = await User.findById(req.userId);

        if (!user || !user.verified) {
            return res.status(404).json({
                message: "Your Chatora account could not be found."
            });
        }

        const referralCode = await ensureReferralCode(user);

        const baseUrl = (
            process.env.RENDER_EXTERNAL_URL ||
            (req.protocol + "://" + req.get("host"))
        ).replace(/\/$/, "");

        const inviteLink =
            baseUrl + "/invite/" + referralCode;

        return res.json({
            referralCode,
            inviteLink
        });

    } catch (error) {
        console.error("Invitation link error:", error);

        return res.status(500).json({
            message: "Unable to create your invitation link."
        });
    }
});

// =====================================
// SIGNUP - NAME + PHONE + EMAIL + OTP
// =====================================

app.post("/auth/signup/request-code", async (req, res) => {
    try {
        const name = String(req.body.name || "").trim();
        const phone = normalizePhone(req.body.phone);
        const email = normalizeEmail(req.body.email);
        const method = String(req.body.method || "").toLowerCase();

        const referralCode = String(
            req.body.referralCode || ""
        ).trim().toUpperCase();

        if (name.length < 2) {
            return res.status(400).json({
                message: "Please enter your name."
            });
        }

        if (!/^\d{7,15}$/.test(phone)) {
            return res.status(400).json({
                message: "Enter a valid phone number with country code."
            });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({
                message: "Enter a valid email address."
            });
        }

        if (!["email", "telegram"].includes(method)) {
            return res.status(400).json({
                message: "Choose Email or Telegram verification."
            });
        }

        const existingPhone = await findUserByPhone(phone);

        if (existingPhone) {
            return res.status(409).json({
                message: "This phone number already has a Chatora account. Please log in."
            });
        }

        const existingEmail = await findUserByEmail(email);

        if (existingEmail) {
            return res.status(409).json({
                message: "This email address already has a Chatora account."
            });
        }

        let referrer = null;

        if (referralCode) {
            if (!/^[A-F0-9]{12}$/.test(referralCode)) {
                return res.status(400).json({
                    message: "This invitation code is invalid."
                });
            }

            referrer = await User.findOne({
                referralCode,
                verified: true
            });

            if (!referrer) {
                return res.status(400).json({
                    message: "This invitation link is invalid or expired."
                });
            }
        }

        const result = await createOtpChallenge({
            phone,
            email,
            name,
            purpose: "signup",
            method,
            referredBy: referrer ? referrer._id : null
        });

        if (method === "email") {
            const challenge = await OTP.findOne({
                phone,
                purpose: "signup"
            });

            try {
                await deliverOtp(challenge, result.code, null);
            } catch (deliveryError) {
                await OTP.deleteOne({ _id: challenge._id });
                throw deliveryError;
            }

            return res.json({
                message: "Your verification code has been sent to your email."
            });
        }

        return res.json({
            message: "Open the Chatora Telegram bot and press Start to receive your verification code.",
            telegramLink: result.telegramLink
        });

    } catch (error) {
        console.error("Signup OTP error:", error.message);

        return res.status(500).json({
            message: error.message || "Could not send your verification code."
        });
    }
});

// =====================================
// SIGNUP OTP VERIFICATION
// =====================================

app.post("/auth/signup/verify-code", async (req, res) => {
    try {
        const phone = normalizePhone(req.body.phone);
        const email = normalizeEmail(req.body.email);
        const code = String(req.body.code || "").trim();

        if (
            !/^\d{7,15}$/.test(phone) ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            !/^\d{6}$/.test(code)
        ) {
            return res.status(400).json({
                message: "Enter a valid phone number, email and six-digit code."
            });
        }

        const result = await verifyOtp(
            phone,
            code,
            "signup"
        );

        if (result.error) {
            return res.status(400).json({
                message: result.error
            });
        }

        const challenge = result.challenge;

        if (challenge.email !== email) {
            return res.status(400).json({
                message: "The email address does not match this signup request."
            });
        }

        const existingPhone = await findUserByPhone(phone);
        const existingEmail = await findUserByEmail(email);

        if (existingPhone || existingEmail) {
            await OTP.deleteOne({ _id: challenge._id });

            return res.status(409).json({
                message: "This phone number or email already has an account."
            });
        }

        const referralCode = await generateReferralCode();

        const newUser = await User.create({
            name: challenge.name,
            phone,
            email,
            telegramChatId:
                challenge.method === "telegram"
                    ? challenge.telegramChatId
                    : null,
            referralCode,
            referredBy: challenge.referredBy || null,
            verified: true
        });

        await OTP.deleteOne({
            _id: challenge._id
        });

        return res.status(201).json({
            message: "Your Chatora account has been created successfully.",
            token: createToken(newUser),
            user: {
                id: newUser._id.toString(),
                name: newUser.name,
                phone: newUser.phone,
                email: newUser.email,
                referralCode: newUser.referralCode
            }
        });

    } catch (error) {
        console.error("Signup verification error:", error);

        return res.status(500).json({
            message: "Could not verify your code. Please try again."
        });
    }
});

// =====================================
// TELEGRAM WEBHOOK
// =====================================

app.post("/telegram/webhook", async (req, res) => {
    try {
        const expectedSecret =
            process.env.TELEGRAM_WEBHOOK_SECRET;

        const receivedSecret =
            req.headers["x-telegram-bot-api-secret-token"];

        if (
            !expectedSecret ||
            receivedSecret !== expectedSecret
        ) {
            return res.sendStatus(401);
        }

        const message = req.body && req.body.message;

        if (!message || !message.text || !message.chat) {
            return res.sendStatus(200);
        }

        const text = message.text.trim();
        const chatId = String(message.chat.id);

        if (!text.startsWith("/start")) {
            await sendTelegramMessage(
                chatId,
                "Welcome to Chatora! Use the verification link from the Chatora app to connect your account."
            );

            return res.sendStatus(200);
        }

        const parts = text.split(/\s+/);
        const linkToken = parts[1];

        if (!linkToken) {
            await sendTelegramMessage(
                chatId,
                "Please open Telegram using the link provided inside Chatora."
            );

            return res.sendStatus(200);
        }

        const tokenHash = hashValue(linkToken);

        const challenge = await OTP.findOne({
            telegramLinkTokenHash: tokenHash,
            purpose: "signup",
            method: "telegram"
        });

        if (!challenge) {
            await sendTelegramMessage(
                chatId,
                "This Chatora verification link is invalid or expired. Return to Chatora and request a new code."
            );

            return res.sendStatus(200);
        }

        if (challenge.expiresAt.getTime() < Date.now()) {
            await OTP.deleteOne({
                _id: challenge._id
            });

            await sendTelegramMessage(
                chatId,
                "Your Chatora verification link has expired. Request a new one."
            );

            return res.sendStatus(200);
        }

        challenge.telegramChatId = chatId;
        challenge.telegramLinked = true;
        challenge.telegramLinkTokenHash = null;

        const newCode = crypto
            .randomInt(100000, 1000000)
            .toString();

        challenge.codeHash = await bcrypt.hash(newCode, 10);
        challenge.expiresAt = new Date(Date.now() + 5 * 60 * 1000);
        challenge.attempts = 0;
        challenge.lastSentAt = new Date();

        await challenge.save();

        await sendTelegramMessage(
            chatId,
            "Your Chatora verification code is: " +
            newCode +
            "\n\nIt expires in 5 minutes. Do not share this code with anyone."
        );

        return res.sendStatus(200);

    } catch (error) {
        console.error("Telegram webhook error:", error.message);
        return res.sendStatus(200);
    }
});

// =====================================
// LOGIN - PHONE + EMAIL OR TELEGRAM OTP
// =====================================

app.post("/auth/login/request-code", async (req, res) => {
    try {
        const phone = normalizePhone(req.body.phone);
        const method = String(req.body.method || "").toLowerCase();

        if (!/^\d{7,15}$/.test(phone)) {
            return res.status(400).json({
                message: "Enter a valid phone number."
            });
        }

        if (!["email", "telegram"].includes(method)) {
            return res.status(400).json({
                message: "Choose Email or Telegram verification."
            });
        }

        const user = await findUserByPhone(phone);

        if (!user || !user.verified) {
            return res.status(404).json({
                message: "No verified account was found for this phone number."
            });
        }

        if (method === "email" && !user.email) {
            return res.status(400).json({
                message: "No email address is linked to this account."
            });
        }

        if (method === "telegram" && !user.telegramChatId) {
            return res.status(400).json({
                message: "No Telegram account is linked to this Chatora account."
            });
        }

        const result = await createOtpChallenge({
            phone,
            email: user.email || "",
            name: "",
            purpose: "login",
            method
        });

        const challenge = await OTP.findOne({
            phone,
            purpose: "login"
        });

        try {
            await deliverOtp(challenge, result.code, user);
        } catch (deliveryError) {
            await OTP.deleteOne({
                _id: challenge._id
            });

            throw deliveryError;
        }

        return res.json({
            message: method === "email"
                ? "Your login code has been sent to your registered email."
                : "Your login code has been sent to your linked Telegram account."
        });

    } catch (error) {
        console.error("Login OTP error:", error.message);

        return res.status(500).json({
            message: error.message || "Could not send your login code."
        });
    }
});

// =====================================
// LOGIN OTP VERIFICATION
// =====================================

app.post("/auth/login/verify-code", async (req, res) => {
    try {
        const phone = normalizePhone(req.body.phone);
        const code = String(req.body.code || "").trim();

        if (
            !/^\d{7,15}$/.test(phone) ||
            !/^\d{6}$/.test(code)
        ) {
            return res.status(400).json({
                message: "Enter a valid phone number and six-digit code."
            });
        }

        const result = await verifyOtp(
            phone,
            code,
            "login"
        );

        if (result.error) {
            return res.status(400).json({
                message: result.error
            });
        }

        const user = await findUserByPhone(phone);

        if (!user || !user.verified) {
            await OTP.deleteOne({
                _id: result.challenge._id
            });

            return res.status(404).json({
                message: "Account not found."
            });
        }

        await OTP.deleteOne({
            _id: result.challenge._id
        });

        return res.json({
            message: "Login successful!",
            token: createToken(user),
            user: {
                id: user._id.toString(),
                name: user.name,
                phone: user.phone,
                email: user.email || "",
                referralCode: user.referralCode || ""
            }
        });

    } catch (error) {
        console.error("Login verification error:", error);

        return res.status(500).json({
            message: "Could not verify your login code."
        });
    }
});

// =====================================
// USERS
// =====================================

app.get("/users", authenticateToken, async (req, res) => {
    try {
        const users = await User.find({
            _id: { $ne: req.userId },
            verified: true
        }).select("name phone createdAt");

        res.json(users.map(user => ({
            id: user._id.toString(),
            name: user.name,
            phone: user.phone
        })));

    } catch (error) {
        console.error("Users error:", error);

        res.status(500).json({
            message: "Unable to load users."
        });
    }
});

// =====================================
// PRIVATE MESSAGES
// =====================================

app.get("/messages/:userId", authenticateToken, async (req, res) => {
    try {
        const otherUserId = req.params.userId;

        if (!mongoose.Types.ObjectId.isValid(otherUserId)) {
            return res.status(400).json({
                message: "Invalid contact."
            });
        }

        const messages = await Message.find({
            $or: [
                {
                    sender: req.userId,
                    recipient: otherUserId
                },
                {
                    sender: otherUserId,
                    recipient: req.userId
                }
            ]
        })
        .sort({ createdAt: 1 })
        .limit(500);

        res.json(messages.map(message => ({
            id: message._id.toString(),
            sender: message.sender.toString(),
            recipient: message.recipient.toString(),
            text: message.text,
            createdAt: message.createdAt,
            read: message.read
        })));

    } catch (error) {
        console.error("Message loading error:", error);

        res.status(500).json({
            message: "Unable to load conversation."
        });
    }
});

// =====================================
// SOCKET.IO - AUTHENTICATED MESSAGING
// =====================================

io.use((socket, next) => {
    try {
        const token = socket.handshake.auth.token;

        if (!token) {
            return next(
                new Error("Authentication required.")
            );
        }

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        socket.userId = decoded.userId;
        next();

    } catch (error) {
        next(
            new Error("Invalid or expired login session.")
        );
    }
});

io.on("connection", socket => {
    const userId = socket.userId;

    socket.join(`user:${userId}`);

    console.log(
        "Authenticated Chatora user connected:",
        userId
    );

    socket.on("send-message", async (data, callback) => {
        try {
            const { recipientId, text } = data || {};

            if (
                !mongoose.Types.ObjectId.isValid(recipientId) ||
                typeof text !== "string" ||
                !text.trim() ||
                text.length > 5000
            ) {
                return callback?.({
                    success: false,
                    message: "Invalid message."
                });
            }

            const recipient = await User.findOne({
                _id: recipientId,
                verified: true
            });

            if (!recipient) {
                return callback?.({
                    success: false,
                    message: "Recipient not found."
                });
            }

            const savedMessage = await Message.create({
                sender: userId,
                recipient: recipientId,
                text: text.trim()
            });

            const messageData = {
                id: savedMessage._id.toString(),
                sender: userId,
                recipient: recipientId,
                text: savedMessage.text,
                createdAt: savedMessage.createdAt,
                read: false
            };

            io.to(`user:${recipientId}`).emit(
                "new-message",
                messageData
            );

            socket.emit(
                "new-message",
                messageData
            );

            if (typeof callback === "function") {
                callback({
                    success: true,
                    message: messageData
                });
            }

        } catch (error) {
            console.error("Send message error:", error);

            if (typeof callback === "function") {
                callback({
                    success: false,
                    message: "Message could not be sent."
                });
            }
        }
    });

    socket.on("disconnect", () => {
        console.log("User disconnected:", userId);
    });
});

// =====================================
// TELEGRAM WEBHOOK REGISTRATION
// =====================================

async function registerTelegramWebhook() {
    if (
        !process.env.TELEGRAM_BOT_TOKEN ||
        !process.env.TELEGRAM_WEBHOOK_SECRET
    ) {
        console.log(
            "Telegram webhook not registered: required environment variables are missing."
        );
        return;
    }

    const baseUrl = (
        process.env.RENDER_EXTERNAL_URL ||
        "https://cp-chat.onrender.com"
    ).replace(/\/$/, "");

    await telegramRequest("setWebhook", {
        url: baseUrl + "/telegram/webhook",
        secret_token: process.env.TELEGRAM_WEBHOOK_SECRET
    });

    console.log("Chatora Telegram webhook registered.");
}

// =====================================
// SERVER STARTUP
// =====================================

const PORT = process.env.PORT || 3000;
const HOST = "0.0.0.0";

async function startServer() {
    try {
        if (!process.env.MONGODB_URI) {
            throw new Error("MONGODB_URI is missing.");
        }

        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is missing.");
        }

        await mongoose.connect(process.env.MONGODB_URI);

        try {
            const otpIndexes = await OTP.collection.indexes();

            const oldOtpIndex = otpIndexes.find(index =>
                index.name === "phone_1" &&
                index.unique === true
            );

            if (oldOtpIndex) {
                await OTP.collection.dropIndex(oldOtpIndex.name);
                console.log("Updated the OTP database index.");
            }

        } catch (indexError) {
            console.log(
                "OTP index check:",
                indexError.message
            );
        }

        console.log(
            "Chatora connected to MongoDB successfully!"
        );

        server.listen(PORT, HOST, async () => {
            console.log(
                `Chatora server running on port ${PORT}`
            );

            if (process.env.NODE_ENV === "production") {
                console.log(
                    "Production mode: OTP codes are not printed."
                );
            } else {
                console.log(
                    "Development mode: OTP codes will appear in this CMD window."
                );
            }

            try {
                await registerTelegramWebhook();
            } catch (error) {
                console.error(
                    "Telegram webhook registration failed:",
                    error.message
                );
            }
        });

    } catch (error) {
        console.error(
            "Server startup failed:",
            error.message
        );

        process.exit(1);
    }
}

startServer();