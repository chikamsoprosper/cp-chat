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
    allowedHeaders: ["Content-Type", "Authorization"]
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
// DATABASE MODELS - PHONE ONLY
// =====================================

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },
    phone: {
        type: String,
        required: true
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
        required: true,
        unique: true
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
    codeHash: {
        type: String,
        required: true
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

otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const OTP = mongoose.model("OTP", otpSchema);

// =====================================
// HELPERS
// =====================================

function normalizePhone(value) {
    return String(value || "").replace(/\D/g, "");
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
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        req.userId = decoded.userId;
        next();

    } catch (error) {
        return res.status(401).json({
            message: "Your login session has expired. Please log in again."
        });
    }
}

async function findUserByPhone(phone) {
    const wanted = normalizePhone(phone);

    const users = await User.find({})
        .select("_id name phone verified");

    return users.find(user =>
        normalizePhone(user.phone) === wanted
    ) || null;
}

async function issueOtp(phone, name, purpose, method, res) {
    let challenge = await OTP.findOne({ phone });

    if (
        challenge &&
        Date.now() - challenge.lastSentAt.getTime() < 60000
    ) {
        return res.status(429).json({
            message: "Please wait 60 seconds before requesting another code."
        });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await bcrypt.hash(code, 10);

    if (!challenge) {
        challenge = new OTP({
            phone,
            name: name || "",
            purpose,
            codeHash,
            expiresAt: new Date(Date.now() + 5 * 60 * 1000),
            attempts: 0,
            lastSentAt: new Date()
        });

    } else {
        challenge.name = name || "";
        challenge.purpose = purpose;
        challenge.codeHash = codeHash;
        challenge.expiresAt = new Date(Date.now() + 5 * 60 * 1000);
        challenge.attempts = 0;
        challenge.lastSentAt = new Date();
    }

    await challenge.save();

    if (process.env.NODE_ENV !== "production") {
        console.log("");
        console.log("======================================");
        console.log(" CHATORA DEVELOPMENT OTP");
        console.log(" Phone:", phone);
        console.log(" Purpose:", purpose.toUpperCase());
        console.log(" Method selected:", method.toUpperCase());
        console.log(" OTP CODE:", code);
        console.log(" Expires in: 5 minutes");
        console.log("======================================");
        console.log("");
    }

    return res.json({
        message: process.env.NODE_ENV === "production"
            ? "OTP request received. SMS/voice delivery must be configured."
            : "Verification code generated. Check the server CMD window."
    });
}

async function verifyOtp(phone, code, purpose) {
    const challenge = await OTP.findOne({ phone, purpose });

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
// SIGNUP - NAME + PHONE + OTP
// =====================================

app.post("/auth/signup/request-code", async (req, res) => {
    try {
        const name = String(req.body.name || "").trim();
        const phone = normalizePhone(req.body.phone);
        const method = String(req.body.method || "").toLowerCase();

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

        if (!["sms", "voice"].includes(method)) {
            return res.status(400).json({
                message: "Choose SMS or voice call verification."
            });
        }

        const existingUser = await findUserByPhone(phone);

        if (existingUser) {
            return res.status(409).json({
                message: "This phone number already has an account. Please log in."
            });
        }

        return await issueOtp(
            phone,
            name,
            "signup",
            method,
            res
        );

    } catch (error) {
        console.error("Signup OTP error:", error);

        return res.status(500).json({
            message: "Could not generate the verification code."
        });
    }
});

app.post("/auth/signup/verify-code", async (req, res) => {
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
            "signup"
        );

        if (result.error) {
            return res.status(400).json({
                message: result.error
            });
        }

        const existingUser = await findUserByPhone(phone);

        if (existingUser) {
            await OTP.deleteOne({
                _id: result.challenge._id
            });

            return res.status(409).json({
                message: "This phone number already has an account. Please log in."
            });
        }

        const newUser = await User.create({
            name: result.challenge.name,
            phone,
            verified: true
        });

        await OTP.deleteOne({
            _id: result.challenge._id
        });

        return res.status(201).json({
            message: "Your Chatora account has been created successfully.",
            token: createToken(newUser),
            user: {
                id: newUser._id.toString(),
                name: newUser.name,
                phone: newUser.phone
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
// LOGIN - PHONE + OTP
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

        if (!["sms", "voice"].includes(method)) {
            return res.status(400).json({
                message: "Choose SMS or voice call verification."
            });
        }

        const user = await findUserByPhone(phone);

        if (!user || !user.verified) {
            return res.status(404).json({
                message: "No verified account was found for this phone number."
            });
        }

        return await issueOtp(
            phone,
            "",
            "login",
            method,
            res
        );

    } catch (error) {
        console.error("Login OTP error:", error);

        return res.status(500).json({
            message: "Could not generate the login code."
        });
    }
});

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
                phone: user.phone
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

        await mongoose.connect(
            process.env.MONGODB_URI
        );

        // Remove the old unique email index if it exists.
        // This does not delete users, accounts, or messages.

        try {
            const indexes = await User.collection.indexes();

            const oldEmailIndex = indexes.find(index =>
                index.name === "email_1" ||
                (index.key && index.key.email === 1)
            );

            if (oldEmailIndex) {
                await User.collection.dropIndex(
                    oldEmailIndex.name
                );

                console.log(
                    "Removed the obsolete email-only database index."
                );
            }

        } catch (indexError) {
            console.log(
                "Email index check:",
                indexError.message
            );
        }

        console.log(
            "Chatora connected to MongoDB successfully!"
        );

        server.listen(PORT, HOST, () => {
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