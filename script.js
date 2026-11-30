// ========================================
// CHATORA - COMPLETE MAIN SCRIPT
// ========================================


// ========================================
// 1. BACKEND CONNECTION
// ========================================

function getBackendURL() {
    return window.location.hostname === "localhost" ||
           window.location.hostname === "127.0.0.1"
        ? "http://localhost:3000"
        : "https://cp-chat.onrender.com";
}


// ========================================
// 2. DARK MODE - APPLY BEFORE OTHER FEATURES
// ========================================

if (!localStorage.getItem("theme")) {
    localStorage.setItem("theme", "dark");
}

function applyTheme() {
    const theme = localStorage.getItem("theme") || "dark";

    document.documentElement.classList.toggle(
        "dark-mode",
        theme === "dark"
    );

    document.body.classList.toggle(
        "dark-mode",
        theme === "dark"
    );
}

applyTheme();

const darkModeBtn = document.getElementById("darkModeBtn");

if (darkModeBtn) {
    darkModeBtn.addEventListener("click", function () {
        const currentTheme = localStorage.getItem("theme");

        localStorage.setItem(
            "theme",
            currentTheme === "dark" ? "light" : "dark"
        );

        applyTheme();
    });
}


// ========================================
// 3. NOTIFICATIONS
// ========================================

if ("Notification" in window &&
    Notification.permission === "default") {
    Notification.requestPermission();
}

function showNotification(title, body) {
    if ("Notification" in window &&
        Notification.permission === "granted") {
        new Notification(title || "Chatora", {
            body: body || "",
            icon: "images/chatora-logo.jpeg"
        });
    }
}


// ========================================
// 4. GLOBAL VARIABLES
// ========================================

let replyMessage = "";

let chatHistory = [];

try {
    chatHistory = JSON.parse(
        localStorage.getItem("chatHistory") || "[]"
    );

    if (!Array.isArray(chatHistory)) chatHistory = [];
} catch (error) {
    chatHistory = [];
}

function saveChatHistory() {
    localStorage.setItem(
        "chatHistory",
        JSON.stringify(chatHistory)
    );
}

function getMessageTime() {
    return new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
}


// ========================================
// 5. PAGE NAVIGATION HELPER
// ========================================

function openChatoraPage(page) {
    window.location.href = page;
}

function connectButton(id, page) {
    const button = document.getElementById(id);

    if (button) {
        button.addEventListener("click", function () {
            openChatoraPage(page);
        });
    }
}


// ========================================
// 6. LOGIN
// ========================================

const loginBtn = document.getElementById("loginBtn");

if (loginBtn) {
    loginBtn.addEventListener("click", async function () {
        const email = document.getElementById("email")?.value.trim();
        const password = document.getElementById("password")?.value;

        if (!email || !password) {
            alert("Please enter your email and password.");
            return;
        }

        loginBtn.disabled = true;
        loginBtn.textContent = "Logging in...";

        try {
            const response = await fetch(getBackendURL() + "/login", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ email, password })
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || "Login failed.");
            }

            if (!data.token || !data.user) {
                throw new Error("The server did not return login details.");
            }

            localStorage.setItem("loggedIn", "true");
            localStorage.setItem("ChatoraToken", data.token);
            localStorage.setItem("ChatoraUserId", data.user.id);
            localStorage.setItem("profileName", data.user.name || "");
            localStorage.setItem("profilePhone", data.user.phone || "");
            localStorage.setItem("profileEmail", data.user.email || "");

            alert("Login successful!");
            openChatoraPage("home.html");

        } catch (error) {
            console.error(error);
            alert(error.message || "Cannot connect to Chatora server.");

            loginBtn.disabled = false;
            loginBtn.textContent = "Login";
        }
    });
}


// ========================================
// 7. AUTHENTICATION
// ========================================

const protectedPages = [
    "home.html",
    "chat.html",
    "contacts.html",
    "profile.html",
    "editprofile.html",
    "settings.html",
    "notifications.html",
    "calls.html",
    "updates.html",
    "new-group.html",
    "broadcast.html",
    "starred.html",
    "linked.html",
    "advertise.html",
    "lists.html",
    "communities.html",
    "contact-info.html",
    "camera.html",
    "voicecall.html",
    "videocall.html",
    "addcontact.html",
    "privacy.html",
    "about.html"
];

const currentPage = location.pathname.split("/").pop();

if (
    protectedPages.includes(currentPage) &&
    !localStorage.getItem("ChatoraToken")
) {
    openChatoraPage("login.html");
}


// ========================================
// 8. CHAT PAGE ELEMENTS
// ========================================

const backBtn = document.getElementById("backBtn");
const sendBtn = document.getElementById("sendBtn");
const messageInput = document.getElementById("messageInput");
const messages = document.getElementById("messages");

const chatName = document.getElementById("chatName");
const chatUsername = document.getElementById("chatUsername");

if (chatName) {
    chatName.textContent =
        localStorage.getItem("chatName") || "Unknown User";
}

if (chatUsername) {
    chatUsername.textContent =
        localStorage.getItem("chatUsername") || "@unknown";
}

const forwarded = localStorage.getItem("forwardMessage");

if (forwarded && messageInput) {
    messageInput.value = forwarded;
    localStorage.removeItem("forwardMessage");
}


// ========================================
// 9. DISPLAY MESSAGES
// ========================================

function displayMessage(message, isMine) {
    if (!messages) return null;

    const messageElement = document.createElement("div");
    messageElement.className = isMine ? "sent" : "received";

    const messageText = document.createElement("div");
    messageText.className = "message-text";
    messageText.textContent = message.text || "";

    const messageInfo = document.createElement("div");
    messageInfo.className = "message-info";
    messageInfo.textContent = message.time || getMessageTime();

    if (isMine) {
        const tick = document.createElement("span");
        tick.className = "tick";
        tick.textContent = "✓";
        messageInfo.appendChild(tick);
    }

    const reaction = document.createElement("div");
    reaction.className = "reaction";

    messageElement.appendChild(messageText);
    messageElement.appendChild(messageInfo);
    messageElement.appendChild(reaction);

    messages.appendChild(messageElement);
    messages.scrollTop = messages.scrollHeight;

    return messageElement;
}


// ========================================
// 10. RESTORE CHAT HISTORY
// ========================================

function restoreChatHistory() {
    if (!messages) return;

    messages.innerHTML = "";

    chatHistory.forEach(function (savedMessage, index) {
        if (savedMessage.type === "text") {
            const element = displayMessage(savedMessage, true);

            if (element) {
                element.dataset.historyIndex = index;
                addMessageActions(element);
            }
        }

        if (savedMessage.type === "image") {
            const element = document.createElement("div");
            element.className = "sent";
            element.dataset.historyIndex = index;

            const image = document.createElement("img");
            image.src = savedMessage.image;
            image.className = "chat-image";
            image.alt = "Sent image";

            const info = document.createElement("div");
            info.className = "message-info";
            info.textContent = savedMessage.time || "";

            const reaction = document.createElement("div");
            reaction.className = "reaction";

            element.appendChild(image);
            element.appendChild(info);
            element.appendChild(reaction);

            messages.appendChild(element);

            addImageActions(element);
            addExtraImageFeatures(element);
        }
    });

    messages.scrollTop = messages.scrollHeight;
}

restoreChatHistory();


// ========================================
// 11. BACK BUTTONS
// ========================================

connectButton("backBtn", "home.html");
connectButton("backHome", "home.html");
connectButton("backProfile", "profile.html");
connectButton("backProfilePage", "home.html");
connectButton("backSettings", "home.html");
connectButton("backNotifications", "settings.html");
connectButton("backAbout", "settings.html");
connectButton("backPrivacy", "settings.html");
connectButton("backCalls", "home.html");


// ========================================
// 12. MESSAGE ACTIONS
// ========================================

function addMessageActions(element) {
    let pressTimer;

    element.addEventListener("dblclick", function () {
        const emoji = prompt("Choose a reaction:\n❤️ 😂 👍 😮 😢 😡");

        if (emoji) {
            element.querySelector(".reaction").textContent = emoji;
        }
    });

    element.addEventListener("click", function (event) {
        if (!event.shiftKey) return;

        element.classList.toggle("starred");

        let star = element.querySelector(".star");

        if (element.classList.contains("starred")) {
            if (!star) {
                star = document.createElement("span");
                star.className = "star";
                star.textContent = "⭐";
                element.appendChild(star);
            }
        } else if (star) {
            star.remove();
        }
    });

    function showMessageMenu() {
        const textElement = element.querySelector(".message-text");

        if (!textElement) return;

        const option = prompt(
            "Choose:\n" +
            "1 = Reply\n" +
            "2 = Edit\n" +
            "3 = Delete\n" +
            "4 = Copy\n" +
            "5 = Forward"
        );

        const index = Number(element.dataset.historyIndex);
        const validIndex = Number.isInteger(index) &&
                           index >= 0 &&
                           index < chatHistory.length;

        if (option === "1") {
            replyMessage = textElement.textContent;
            alert("Replying to: " + replyMessage);
        }

        if (option === "2") {
            const edited = prompt(
                "Edit message:",
                textElement.textContent
            );

            if (edited !== null && edited.trim()) {
                textElement.textContent = edited;

                if (validIndex) {
                    chatHistory[index].text = edited;
                    saveChatHistory();
                }
            }
        }

        if (option === "3" && confirm("Delete this message?")) {
            if (validIndex) {
                chatHistory.splice(index, 1);
                saveChatHistory();
            }

            element.remove();
            refreshHistoryIndexes();
        }

        if (option === "4") {
            const text = textElement.textContent;

            if (navigator.clipboard) {
                navigator.clipboard.writeText(text)
                    .then(() => alert("Message copied!"))
                    .catch(() => alert("Could not copy message."));
            } else {
                alert("Copy is not supported by this browser.");
            }
        }

        if (option === "5") {
            localStorage.setItem(
                "forwardMessage",
                textElement.textContent
            );

            alert("Message forwarded. Open a chat to send it.");
        }
    }

    element.addEventListener("contextmenu", function (event) {
        event.preventDefault();
        showMessageMenu();
    });

    element.addEventListener("touchstart", function () {
        pressTimer = setTimeout(showMessageMenu, 700);
    });

    element.addEventListener("touchend", function () {
        clearTimeout(pressTimer);
    });

    element.addEventListener("touchmove", function () {
        clearTimeout(pressTimer);
    });
}


// ========================================
// 13. SEND MESSAGE
// ========================================

if (sendBtn && messageInput) {
    sendBtn.addEventListener("click", function () {
        const text = messageInput.value.trim();

        if (!text) return;

        const token = localStorage.getItem("chatoraToken");
        const recipientId = localStorage.getItem("chatUserId");

        if (!token || !recipientId) {
            alert("Please select a contact and log in.");
            return;
        }

        if (!window.chatSocket || !window.chatSocket.connected) {
            alert("Not connected to Chatora server.");
            return;
        }

        const newMessage = {
            type: "text",
            text: text,
            time: getMessageTime(),
            reply: replyMessage || ""
        };

        const element = displayMessage(newMessage, true);

        chatHistory.push(newMessage);
        saveChatHistory();

        if (element) {
            element.dataset.historyIndex = chatHistory.length - 1;
            addMessageActions(element);
        }

        messageInput.value = "";
        replyMessage = "";

        window.chatSocket.emit(
            "send-message",
            {
                recipientId: recipientId,
                text: text
            },
            function (response) {
                if (response && response.error) {
                    alert(response.error);
                }
            }
        );

        showNotification("Chatora", text);
    });

    messageInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            event.preventDefault();
            sendBtn.click();
        }
    });
}


// ========================================
// 14. EMOJI PICKER
// ========================================

const emojiBtn = document.getElementById("emojiBtn");
const emojiPicker = document.getElementById("emojiPicker");

if (emojiBtn && emojiPicker) {
    emojiBtn.addEventListener("click", function () {
        emojiPicker.classList.toggle("show");
    });

    emojiPicker.querySelectorAll("span").forEach(function (emoji) {
        emoji.addEventListener("click", function () {
            if (!messageInput) return;

            messageInput.value += emoji.textContent;
            messageInput.focus();
            emojiPicker.classList.remove("show");
        });
    });
}


// ========================================
// 15. REAL CONTACTS
// ========================================

const searchUser = document.getElementById("searchUser");
const userList = document.getElementById("userList");

window.ChatoraUsers = [];

async function loadRealUsers() {
    if (!userList) return;

    const token = localStorage.getItem("chatoraToken");

    if (!token) {
        openCPPage("login.html");
        return;
    }

    userList.textContent = "Loading contacts...";

    try {
        const response = await fetch(getBackendURL() + "/users", {
            headers: {
                "Authorization": "Bearer " + token
            }
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Could not load contacts.");
        }

        window.cpChatUsers = Array.isArray(data)
            ? data
            : data.users || [];

        displayUsers(window.cpChatUsers);

    } catch (error) {
        console.error(error);
        userList.textContent = error.message;
    }
}

function displayUsers(list) {
    if (!userList) return;

    userList.innerHTML = "";

    if (!list.length) {
        userList.textContent = "No registered users found.";
        return;
    }

    list.forEach(function (user) {
        const card = document.createElement("div");
        card.className = "user-card";

        const image = document.createElement("img");
        image.src = user.profileImage || "images/chatora-logo.jpeg";
        image.className = "user-photo";
        image.alt = "Profile";

        const details = document.createElement("div");
        details.className = "user-details";

        const name = document.createElement("h3");
        name.textContent = user.name || "Chatora User";

        const username = document.createElement("p");
        username.textContent = user.username || "";

        const phone = document.createElement("small");
        phone.textContent = user.phone || "";

        const button = document.createElement("button");
        button.className = "add-btn";
        button.textContent = "Chat";

        details.appendChild(name);
        details.appendChild(username);
        details.appendChild(phone);

        card.appendChild(image);
        card.appendChild(details);
        card.appendChild(button);

        function openConversation() {
            localStorage.setItem("chatUserId", user._id || user.id);
            localStorage.setItem("chatName", user.name || "Chatora User");
            localStorage.setItem("chatUsername", user.username || "");

            openCPPage("chat.html");
        }

        card.addEventListener("click", openConversation);

        button.addEventListener("click", function (event) {
            event.stopPropagation();
            openConversation();
        });

        userList.appendChild(card);
    });
}

if (userList) loadRealUsers();

if (searchUser) {
    searchUser.addEventListener("input", function () {
        const search = this.value.toLowerCase();

        const filtered = window.cpChatUsers.filter(function (user) {
            return (
                (user.name || "").toLowerCase().includes(search) ||
                (user.username || "").toLowerCase().includes(search) ||
                (user.phone || "").includes(search)
            );
        });

        displayUsers(filtered);
    });
}


// ========================================
// 16. PROFILE
// ========================================

connectButton("profileBtn", "profile.html");
connectButton("editProfileBtn", "editprofile.html");

const saveProfileBtn = document.getElementById("saveProfileBtn");
const profileImage = document.getElementById("profileImage");

if (saveProfileBtn) {
    saveProfileBtn.addEventListener("click", function () {
        const newName = document.getElementById("newName")?.value.trim();
        const newUsername = document.getElementById("newUsername")?.value.trim();

        if (newName) localStorage.setItem("profileName", newName);
        if (newUsername) localStorage.setItem("profileUsername", newUsername);

        if (profileImage && profileImage.files.length) {
            const reader = new FileReader();

            reader.onload = function () {
                localStorage.setItem("profileImage", reader.result);
                openChatoraPage("profile.html");
            };

            reader.readAsDataURL(profileImage.files[0]);
        } else {
            openCPPage("profile.html");
        }
    });
}

const profileNameElement = document.getElementById("profileName");
const profileUsernameElement = document.getElementById("profileUsername");
const profilePhoto = document.querySelector(".profile-photo");

if (profileNameElement) {
    profileNameElement.textContent =
        localStorage.getItem("profileName") || "Chikamso Prosper";
}

if (profileUsernameElement) {
    profileUsernameElement.textContent =
        localStorage.getItem("profileUsername") || "@chikamsopro";
}

if (profilePhoto && localStorage.getItem("profileImage")) {
    profilePhoto.src = localStorage.getItem("profileImage");
}


// ========================================
// 17. SETTINGS AND INFORMATION PAGES
// ========================================

connectButton("settingsNavBtn", "settings.html");
connectButton("settingsMenuBtn", "settings.html");
connectButton("profileSetting", "profile.html");
connectButton("notificationsBtn", "notifications.html");
connectButton("aboutBtn", "about.html");
connectButton("privacyBtn", "privacy.html");
connectButton("callsNavBtn", "calls.html");
connectButton("contactsNavBtn", "contacts.html");
connectButton("updatesBtn", "updates.html");


// ========================================
// 18. CALL NAVIGATION
// ========================================

connectButton("endCallBtn", "chat.html");
connectButton("endVideoCallBtn", "chat.html");
connectButton("voiceCallBtn", "voicecall.html");
connectButton("videoCallBtn", "videocall.html");


// ========================================
// 19. SEARCH MESSAGES
// ========================================

const searchMessage = document.getElementById("searchMessage");

if (searchMessage) {
    searchMessage.addEventListener("input", function () {
        const search = this.value.toLowerCase();

        document.querySelectorAll(".sent, .received").forEach(function (item) {
            item.style.display =
                item.textContent.toLowerCase().includes(search)
                    ? ""
                    : "none";
        });
    });
}


// ========================================
// 20. PIN CHATS
// ========================================

document.querySelectorAll(".chat-item").forEach(function (chat) {
    chat.addEventListener("contextmenu", function (event) {
        event.preventDefault();

        chat.classList.toggle("pinned");

        let pin = chat.querySelector(".pin-icon");

        if (chat.classList.contains("pinned")) {
            if (!pin) {
                pin = document.createElement("span");
                pin.className = "pin-icon";
                pin.textContent = "📌";
                chat.appendChild(pin);
            }

            chat.parentNode.insertBefore(chat, chat.parentNode.firstChild);

        } else if (pin) {
            pin.remove();
        }
    });
});


// ========================================
// 21. TYPING STATUS
// ========================================

const typingStatus = document.getElementById("typingStatus");

if (messageInput && typingStatus) {
    messageInput.addEventListener("input", function () {
        typingStatus.textContent = "You are typing...";

        clearTimeout(window.typingTimer);

        window.typingTimer = setTimeout(function () {
            typingStatus.textContent = "";
        }, 1000);
    });
}


// ========================================
// 22. CHAT WALLPAPER
// ========================================

const chatPage = document.querySelector(".chat-page");

if (chatPage) {
    chatPage.style.backgroundImage = "url('./wallpapers/wall2.jpg')";
    chatPage.style.backgroundSize = "cover";
    chatPage.style.backgroundPosition = "center";
    chatPage.style.backgroundRepeat = "no-repeat";
}


// ========================================
// 23. VOICE RECORDING
// ========================================

const voiceBtn = document.getElementById("voiceBtn");

let mediaRecorder;
let audioChunks = [];
let recording = false;

if (voiceBtn) {
    voiceBtn.addEventListener("click", async function () {
        if (!recording) {
            if (!navigator.mediaDevices ||
                !navigator.mediaDevices.getUserMedia ||
                !window.MediaRecorder) {
                alert("Voice recording is not supported by this browser.");
                return;
            }

            let stream;

            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    audio: true
                });
            } catch (error) {
                alert("Microphone permission denied.");
                return;
            }

            mediaRecorder = new MediaRecorder(stream);
            audioChunks = [];

            mediaRecorder.ondataavailable = function (event) {
                audioChunks.push(event.data);
            };

            mediaRecorder.onstop = function () {
                const blob = new Blob(audioChunks, {
                    type: "audio/webm"
                });

                const url = URL.createObjectURL(blob);
                const audio = document.createElement("audio");

                audio.controls = true;
                audio.src = url;

                const audioMessage = document.createElement("div");
                audioMessage.className = "sent";
                audioMessage.appendChild(audio);

                if (messages) {
                    messages.appendChild(audioMessage);
                    messages.scrollTop = messages.scrollHeight;
                }

                stream.getTracks().forEach(track => track.stop());
            };

            mediaRecorder.start();
            recording = true;
            voiceBtn.textContent = "⏹";

        } else {
            mediaRecorder.stop();
            recording = false;
            voiceBtn.textContent = "🎤";
        }
    });
}


// ========================================
// 24. ATTACHMENTS
// ========================================

const attachBtn = document.getElementById("attachBtn");
const attachInput = document.getElementById("attachInput");

if (attachBtn && attachInput) {
    attachBtn.addEventListener("click", () => attachInput.click());
}

if (attachInput) {
    attachInput.addEventListener("change", function () {
        Array.from(this.files).forEach(function (file) {
            const element = document.createElement("div");
            element.className = "sent";

            const details = document.createElement("div");
            details.className = "file-message";
            details.textContent =
                "📄 " + file.name +
                " (" + (file.size / 1024).toFixed(1) + " KB)";

            const info = document.createElement("div");
            info.className = "message-info";
            info.textContent = getMessageTime();

            element.appendChild(details);
            element.appendChild(info);

            if (messages) {
                messages.appendChild(element);
                messages.scrollTop = messages.scrollHeight;
            }

            showNotification("Chatora", "File selected: " + file.name);
        });

        this.value = "";
    });
}


// ========================================
// 25. CAMERA AND IMAGE PREVIEW
// ========================================

const cameraBtn = document.getElementById("cameraBtn");
const cameraInput = document.getElementById("cameraInput");
const preview = document.getElementById("imagePreview");
const previewImg = document.getElementById("previewImg");
const sendImageBtn = document.getElementById("sendImage");
const cancelImageBtn = document.getElementById("cancelImage");

let selectedImage = "";

const forwardedImage = localStorage.getItem("forwardImage");

if (forwardedImage) {
    selectedImage = forwardedImage;

    if (preview && previewImg) {
        previewImg.src = selectedImage;
        preview.classList.remove("hidden");
    }

    localStorage.removeItem("forwardImage");
}

if (cameraBtn && cameraInput) {
    cameraBtn.addEventListener("click", () => cameraInput.click());
}

if (cameraInput) {
    cameraInput.addEventListener("change", function () {
        const file = this.files[0];

        if (!file) return;

        if (!file.type.startsWith("image/")) {
            alert("Please select an image.");
            this.value = "";
            return;
        }

        const reader = new FileReader();

        reader.onload = function (event) {
            selectedImage = event.target.result;

            if (preview && previewImg) {
                previewImg.src = selectedImage;
                preview.classList.remove("hidden");
            }
        };

        reader.readAsDataURL(file);
    });
}

if (cancelImageBtn) {
    cancelImageBtn.addEventListener("click", function () {
        if (preview) preview.classList.add("hidden");
        if (previewImg) previewImg.src = "";
        if (cameraInput) cameraInput.value = "";

        selectedImage = "";
    });
}

if (sendImageBtn) {
    sendImageBtn.addEventListener("click", function () {
        if (!selectedImage || !messages) return;

        const element = document.createElement("div");
        element.className = "sent";

        const image = document.createElement("img");
        image.src = selectedImage;
        image.className = "chat-image";
        image.alt = "Sent image";

        const info = document.createElement("div");
        info.className = "message-info";
        info.textContent = getMessageTime();

        const reaction = document.createElement("div");
        reaction.className = "reaction";

        element.appendChild(image);
        element.appendChild(info);
        element.appendChild(reaction);

        messages.appendChild(element);

        chatHistory.push({
            type: "image",
            image: selectedImage,
            time: getMessageTime()
        });

        saveChatHistory();

        element.dataset.historyIndex = chatHistory.length - 1;

        addImageActions(element);
        addExtraImageFeatures(element);

        showNotification("Chatora", "Image added to chat.");

        messages.scrollTop = messages.scrollHeight;

        selectedImage = "";

        if (preview) preview.classList.add("hidden");
        if (previewImg) previewImg.src = "";
        if (cameraInput) cameraInput.value = "";

        localStorage.removeItem("forwardImage");
    });
}


// ========================================
// 26. IMAGE ACTIONS
// ========================================

function addImageActions(element) {
    element.addEventListener("dblclick", function () {
        const emoji = prompt("Choose a reaction:\n❤️ 😂 👍 😮 😢 😡");

        if (emoji) {
            element.querySelector(".reaction").textContent = emoji;
        }
    });

    element.addEventListener("contextmenu", function (event) {
        event.preventDefault();

        const option = prompt(
            "Choose:\n1 = Delete\n2 = Save\n3 = Forward"
        );

        if (option === "1" && confirm("Delete image?")) {
            const index = Number(element.dataset.historyIndex);

            if (Number.isInteger(index) &&
                index >= 0 &&
                index < chatHistory.length) {
                chatHistory.splice(index, 1);
                saveChatHistory();
            }

            element.remove();
            refreshHistoryIndexes();
        }

        if (option === "2") {
            const img = element.querySelector("img");

            if (img) {
                const link = document.createElement("a");
                link.href = img.src;
                link.download = "cp-chat-image.jpg";
                link.click();
            }
        }

        if (option === "3") {
            const img = element.querySelector("img");

            if (img) {
                localStorage.setItem("forwardImage", img.src);
                alert("Image forwarded. Open a chat to send it.");
            }
        }
    });
}

function addExtraImageFeatures(element) {
    element.addEventListener("click", function (event) {
        if (event.shiftKey) return;

        const info = element.querySelector(".message-info");

        if (info) {
            alert("Image Information\n\nTime: " + info.textContent);
        }
    });

    element.addEventListener("mousedown", function (event) {
        if (event.ctrlKey) {
            element.classList.toggle("pinned");
        }
    });
}


// ========================================
// 27. REFRESH HISTORY INDEXES
// ========================================

function refreshHistoryIndexes() {
    if (!messages) return;

    const elements = messages.querySelectorAll(
        ".sent[data-history-index]"
    );

    elements.forEach(function (element) {
        const index = Number(element.dataset.historyIndex);

        if (index >= chatHistory.length) {
            element.remove();
        } else {
            element.dataset.historyIndex = index;
        }
    });
}


// ========================================
// 28. SIGNUP
// ========================================

const signupBtn = document.getElementById("signupBtn");

if (signupBtn) {
    signupBtn.addEventListener("click", async function (event) {
        event.preventDefault();

        const name = document.getElementById("signupName")?.value.trim();
        const phone = document.getElementById("signupPhone")?.value.trim();
        const email = document.getElementById("signupEmail")?.value.trim();
        const password = document.getElementById("signupPassword")?.value;
        const message = document.getElementById("signupMessage");

        if (!name || !phone || !email || !password) {
            if (message) message.textContent = "Please fill in all fields.";
            return;
        }

        signupBtn.disabled = true;
        signupBtn.textContent = "Creating account...";

        try {
            const response = await fetch(getBackendURL() + "/signup", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ name, phone, email, password })
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || "Signup failed.");
            }

            localStorage.setItem("pendingVerificationEmail", email);

            if (message) {
                message.textContent =
                    data.message || "Account created. Please verify your email.";
            }

            const options = document.getElementById("verificationOptions");

            if (options) options.style.display = "block";

            showNotification("Chatora", "Account created successfully!");

        } catch (error) {
            if (message) {
                message.textContent = error.message;
            } else {
                alert(error.message);
            }
        } finally {
            signupBtn.disabled = false;
            signupBtn.textContent = "Create Account";
        }
    });
}


// ========================================
// 29. EMAIL VERIFICATION
// ========================================

const emailVerifyBtn = document.getElementById("emailVerifyBtn");

if (emailVerifyBtn) {
    emailVerifyBtn.addEventListener("click", async function () {
        const email = localStorage.getItem("pendingVerificationEmail");

        if (!email) {
            alert("Please create an account first.");
            return;
        }

        const code = prompt("Enter the verification code sent by the server:");

        if (!code) return;

        try {
            const response = await fetch(getBackendURL() + "/verify-email", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    email,
                    code: code.trim()
                })
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || "Verification failed.");
            }

            localStorage.removeItem("pendingVerificationEmail");

            alert("Email verified successfully!");
            openCPPage("login.html");

        } catch (error) {
            alert(error.message);
        }
    });
}


// ========================================
// 30. SMS AND VOICE VERIFICATION
// ========================================

connectButton("smsVerifyBtn", "verification.html");
connectButton("voiceVerifyBtn", "verification.html");


// ========================================
// 31. STATUS / UPDATES
// ========================================

const myStatus = document.querySelector(".my-status");
const statusInput = document.getElementById("statusInput");
const statusImage = document.getElementById("statusImage");

let savedStatus = [];

try {
    savedStatus = JSON.parse(localStorage.getItem("myStatus") || "[]");
    if (!Array.isArray(savedStatus)) savedStatus = [];
} catch (error) {
    savedStatus = [];
}

function displayMyStatus() {
    if (!myStatus) return;

    myStatus.innerHTML = "";

    savedStatus.forEach(function (status) {
        const item = document.createElement("div");
        item.className = "status-item";

        if (status.type === "image") {
            const image = document.createElement("img");
            image.src = status.content;
            image.alt = "My status";
            image.style.width = "60px";
            image.style.height = "60px";
            image.style.objectFit = "cover";
            image.style.borderRadius = "50%";

            item.appendChild(image);
        } else {
            const text = document.createElement("p");
            text.textContent = status.content;
            item.appendChild(text);
        }

        item.addEventListener("click", function () {
            if (status.type === "image") {
                window.open(status.content, "_blank");
            } else {
                alert(status.content);
            }
        });

        myStatus.appendChild(item);
    });
}

displayMyStatus();

if (statusInput) {
    statusInput.addEventListener("change", function () {
        const text = this.value.trim();

        if (!text) return;

        savedStatus.push({
            type: "text",
            content: text,
            date: new Date().toISOString()
        });

        localStorage.setItem("myStatus", JSON.stringify(savedStatus));

        this.value = "";
        displayMyStatus();

        alert("Status added!");
    });
}

if (statusImage) {
    statusImage.addEventListener("change", function () {
        const file = this.files[0];

        if (!file) return;

        if (!file.type.startsWith("image/")) {
            alert("Please select an image.");
            return;
        }

        const reader = new FileReader();

        reader.onload = function () {
            savedStatus.push({
                type: "image",
                content: reader.result,
                date: new Date().toISOString()
            });

            localStorage.setItem("myStatus", JSON.stringify(savedStatus));

            displayMyStatus();
            alert("Image status added!");
        };

        reader.readAsDataURL(file);
    });
}


// ========================================
// 32. ADD CONTACT AND NEW CHAT
// ========================================

connectButton("addContactBtn", "addcontact.html");
connectButton("newChatBtn", "contacts.html");


// ========================================
// 33. MAIN THREE-DOT MENU
// ========================================

const menuBtn = document.getElementById("menuBtn");
const moreMenu = document.getElementById("moreMenu");

if (menuBtn && moreMenu) {
    menuBtn.addEventListener("click", function (event) {
        event.stopPropagation();

        moreMenu.style.display =
            moreMenu.style.display === "block" ? "none" : "block";
    });

    document.addEventListener("click", function (event) {
        if (!moreMenu.contains(event.target) &&
            !menuBtn.contains(event.target)) {
            moreMenu.style.display = "none";
        }
    });
}


// ========================================
// 34. SIX MENU PAGES
// ========================================

connectButton("newGroupBtn", "new-group.html");
connectButton("broadcastBtn", "broadcast.html");
connectButton("starredBtn", "starred.html");
connectButton("linkedBtn", "linked.html");
connectButton("advertiseBtn", "advertise.html");
connectButton("communityBtn", "communities.html");
connectButton("listsBtn", "lists.html");


// ========================================
// 35. LOGOUT
// ========================================

const logoutBtn = document.getElementById("logoutBtn");

if (logoutBtn) {
    logoutBtn.addEventListener("click", function () {
        if (!confirm("Are you sure you want to log out?")) return;

        localStorage.removeItem("loggedIn");
        localStorage.removeItem("ChatoraToken");
        localStorage.removeItem("ChatoraUserId");
        localStorage.removeItem("ChatoraUserName");
        localStorage.removeItem("ChatoraUserEmail");
        localStorage.removeItem("ChatoraUserPhone");

        openCPPage("login.html");
    });
}


// ========================================
// 36. CAMERA TOP BUTTON
// ========================================

connectButton("cameraTopBtn", "camera.html");


// ========================================
// 37. CHAT THREE-DOT MENU
// ========================================

const chatMenuBtn = document.getElementById("chatMenuBtn");
const chatMenu = document.getElementById("chatMenu");

if (chatMenuBtn && chatMenu) {
    chatMenuBtn.addEventListener("click", function (event) {
        event.stopPropagation();

        chatMenu.style.display =
            chatMenu.style.display === "block" ? "none" : "block";
    });

    document.addEventListener("click", function (event) {
        if (!chatMenu.contains(event.target) &&
            !chatMenuBtn.contains(event.target)) {
            chatMenu.style.display = "none";
        }
    });
}

connectButton("contactInfoBtn", "contact-info.html");


// ========================================
// 38. HOME CHAT FILTERS
// ========================================

const filterButtons = document.querySelectorAll(".filter-btn");
const chatList = document.getElementById("chatList");
const emptyChats = document.getElementById("emptyChats");

filterButtons.forEach(function (button) {
    button.addEventListener("click", function () {
        filterButtons.forEach(item => item.classList.remove("active"));
        button.classList.add("active");

        const filter = button.dataset.filter ||
                       button.textContent.trim().toLowerCase();

        const chats = chatList
            ? chatList.querySelectorAll(".chat-item")
            : [];

        let visible = 0;

        chats.forEach(function (chat) {
            let show = true;

            if (filter === "unread") {
                show = chat.dataset.unread === "true";
            }

            if (filter === "groups") {
                show = chat.dataset.type === "group";
            }

            if (filter === "favorites") {
                show = chat.dataset.favorite === "true";
            }

            if (filter === "archived") {
                show = chat.dataset.archived === "true";
            }

            if (filter === "all") {
                show = chat.dataset.archived !== "true";
            }

            chat.style.display = show ? "" : "none";

            if (show) visible++;
        });

        if (emptyChats) {
            emptyChats.style.display = visible === 0 ? "block" : "none";
        }
    });
});


// ========================================
// 39. HOME CHAT SEARCH
// ========================================

const searchToggleChatora = document.getElementById("searchToggleBtn");
const searchBoxChatora = document.getElementById("searchBox");
const chatSearchChatora = document.getElementById("chatSearch");
const clearSearchChatora = document.getElementById("clearSearchBtn");

function filterChatsChatora(search) {
    const chats = document.querySelectorAll("#chatList .chat-item");
    let visible = 0;

    chats.forEach(function (chat) {
        const matches = chat.textContent.toLowerCase()
            .includes(search.toLowerCase());

        chat.style.display = matches ? "" : "none";

        if (matches) visible++;
    });

    const empty = document.getElementById("emptyChats");

    if (empty) {
        empty.style.display = visible === 0 ? "block" : "none";
    }
}

if (searchToggleChatora && searchBoxChatora) {
    searchToggleChatora.addEventListener("click", function () {
        searchBoxChatora.classList.toggle("show");

        if (searchBoxChatora.classList.contains("show")) {
            if (chatSearchChatora) chatSearchChatora.focus();
        } else {
            if (chatSearchChatora) chatSearchChatora.value = "";
            filterChatsChatora("");
        }
    });
}

if (chatSearchChatora) {
    chatSearchChatora.addEventListener("input", function () {
        filterChatsChatora(this.value.trim());
    });
}

if (clearSearchChatora) {
    clearSearchChatora.addEventListener("click", function () {
        if (!chatSearchChatora) return;

        chatSearchChatora.value = "";
        filterChatsChatora("");
        chatSearchChatora.focus();
    });
}


// ========================================
// 40. SCRIPT READY
// ========================================

console.log("Chatora script loaded successfully.");
