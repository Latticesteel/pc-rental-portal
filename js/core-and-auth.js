import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updatePassword,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyDHQkwAASTmkXQ-dCxcRedfX1pQ6AEl4G8",
  authDomain: "remote-pc-rental.firebaseapp.com",
  projectId: "remote-pc-rental",
  storageBucket: "remote-pc-rental.firebasestorage.app",
  messagingSenderId: "219094452898",
  appId: "1:219094452898:web:2fc45b710ff9e2771025fb"
};

// Paste your Google Cloud / reCAPTCHA Enterprise Site Key below
export const RECAPTCHA_SITE_KEY = "6LfMxzcuAAAAAEhcF85iF3xVcAbZPMM8rrSXkFwi";

export const ADMIN_EMAIL = "mohanrajramesh4030@gmail.com";
export const BIZ_EMAIL = "business@latticesteel.com";
export const UPI_ID = "9790342116@icici";
export const WA_IN = "919790342116";
export const SMS_US = "+19547512404";
export const MIN_USER_PC_QTY = 5;

export const app = initializeApp(firebaseConfig);

export const appCheck = initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY),
  isTokenAutoRefreshEnabled: true
});

export const auth = getAuth(app);
export const db = getFirestore(app);

let activeUnsubs = [];
let toastTimer = null;
let visitorCurrency = "INR";
const rateLimitMap = new Map();

export function getVisitorCurrency() {
  return visitorCurrency;
}

export function getCurrencySymbol(curr = visitorCurrency) {
  return curr === "USD" ? "$" : "₹";
}

export function setVisitorCurrency(curr) {
  visitorCurrency = curr === "USD" ? "USD" : "INR";
  const inrBtn = document.getElementById("btn-curr-inr");
  const usdBtn = document.getElementById("btn-curr-usd");
  const labelEl = document.getElementById("landing-currency-label");

  if (inrBtn) {
    inrBtn.className = visitorCurrency === "INR" ? "btn-primary btn-sm" : "btn-outline btn-sm";
  }
  if (usdBtn) {
    usdBtn.className = visitorCurrency === "USD" ? "btn-primary btn-sm" : "btn-outline btn-sm";
  }
  if (labelEl) {
    labelEl.textContent = visitorCurrency === "USD" ? "USD ($)" : "INR (₹)";
  }
}

export function checkRateLimit(actionKey, cooldownMs = 4000) {
  const now = Date.now();
  const last = rateLimitMap.get(actionKey) || 0;
  if (now - last < cooldownMs) {
    const waitSec = Math.ceil((cooldownMs - (now - last)) / 1000);
    notifyStatus(`Please wait ${waitSec}s before repeating this action.`);
    return false;
  }
  rateLimitMap.set(actionKey, now);
  return true;
}

export function registerListener(unsubFn) {
  if (typeof unsubFn === "function") activeUnsubs.push(unsubFn);
}

export function clearActiveListeners() {
  activeUnsubs.forEach((fn) => {
    try { fn(); } catch (_) {}
  });
  activeUnsubs = [];
}

export function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[m]));
}

export function sanitizeTextInput(str, maxLen = 400) {
  return String(str || "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function isSafeDownloadUrl(url) {
  if (!url || typeof url !== "string") return false;
  return (
    url.startsWith("data:image/jpeg;base64,") ||
    url.startsWith("data:image/png;base64,") ||
    url.startsWith("data:image/webp;base64,") ||
    url.startsWith("data:application/pdf;base64,") ||
    url.startsWith("https://")
  );
}

export function renderDownloadLink(url, fileName, label) {
  if (!isSafeDownloadUrl(url)) return `<small style="color:var(--muted);">No valid file</small>`;
  const safeName = sanitizeTextInput(fileName || "receipt", 80).replace(/[^a-zA-Z0-9._-]/g, "_");
  return `<a href="${url}" download="${escapeHtml(safeName)}" rel="noopener noreferrer" class="btn btn-outline btn-sm">${escapeHtml(label)}</a>`;
}

export function notifyStatus(msg) {
  const el = document.getElementById("status-toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3400);
}

export function formatCountdown(msRemaining) {
  if (msRemaining <= 0) return "00h 00m 00s (EXPIRED)";
  const totalSec = Math.floor(msRemaining / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
}

export async function compressImageOrFileToDataUrl(file, maxWidth = 1280, quality = 0.72, maxFinalBytes = 750000) {
  if (!file) return { dataUrl: "", fileName: "", wasCompressed: false };

  const allowedTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
  if (!allowedTypes.includes(file.type)) {
    throw new Error("Unsupported file type. Only JPG, PNG, WEBP, or PDF files are allowed.");
  }

  if (file.type === "application/pdf") {
    if (file.size > maxFinalBytes) {
      throw new Error("PDF too large. Please upload a PDF under 750 KB.");
    }
    const rawDataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    return {
      dataUrl: rawDataUrl,
      fileName: sanitizeTextInput(file.name, 80),
      wasCompressed: false
    };
  }

  const rawDataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not load image for compression."));
    el.src = rawDataUrl;
  });

  let targetW = img.naturalWidth || img.width;
  let targetH = img.naturalHeight || img.height;

  if (targetW > maxWidth) {
    targetH = Math.round((targetH * maxWidth) / targetW);
    targetW = maxWidth;
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let currentQuality = quality;
  let compressedUrl = canvas.toDataURL("image/jpeg", currentQuality);

  while (compressedUrl.length * 0.75 > maxFinalBytes && currentQuality > 0.35) {
    currentQuality = Number((currentQuality - 0.1).toFixed(2));
    compressedUrl = canvas.toDataURL("image/jpeg", currentQuality);
  }

  if (compressedUrl.length * 0.75 > maxFinalBytes) {
    throw new Error("Compressed image is still too large. Please crop or pick a smaller image.");
  }

  const baseName = sanitizeTextInput((file.name || "upload").replace(/\.[^.]+$/, ""), 60);
  return {
    dataUrl: compressedUrl,
    fileName: `${baseName}.jpg`,
    wasCompressed: true
  };
}

export function initAuthModule({ getKycRequired, getCurrentBroadcast, onUserChange, onResetSessionState }) {
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("ref")) {
    document.getElementById("signup-ref").value = sanitizeTextInput(urlParams.get("ref"), 80);
  }

  window.switchLandingCurrency = (curr) => {
    setVisitorCurrency(curr);
    notifyStatus(`Display currency set to ${curr === "USD" ? "USD ($)" : "INR (₹)"}.`);
  };

  onAuthStateChanged(auth, (user) => {
    clearActiveListeners();
    onResetSessionState();

    const tiersBox = document.getElementById("rental-tiers-showcase");
    if (!user) {
      tiersBox.classList.remove("hidden");
      document.getElementById("auth-section").classList.remove("hidden");
      document.getElementById("client-dashboard").classList.add("hidden");
      document.getElementById("admin-dashboard").classList.add("hidden");
      document.getElementById("broadcast-banner").classList.add("hidden");
      document.getElementById("btn-nav-signin").classList.remove("hidden");
      document.getElementById("btn-nav-signup").classList.remove("hidden");
      document.getElementById("btn-nav-changepw").classList.add("hidden");
      document.getElementById("btn-nav-signout").classList.add("hidden");
      document.getElementById("user-greeting").classList.add("hidden");
      onUserChange(null);
      return;
    }

    document.getElementById("auth-section").classList.add("hidden");
    document.getElementById("btn-nav-signin").classList.add("hidden");
    document.getElementById("btn-nav-signup").classList.add("hidden");
    document.getElementById("btn-nav-changepw").classList.remove("hidden");
    document.getElementById("btn-nav-signout").classList.remove("hidden");
    document.getElementById("user-greeting").classList.remove("hidden");
    document.getElementById("user-greeting").textContent = user.email;

    const bc = getCurrentBroadcast();
    if (bc) {
      document.getElementById("broadcast-text").textContent = bc;
      document.getElementById("broadcast-banner").classList.remove("hidden");
    }

    onUserChange(user);

    if (user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
      tiersBox.classList.add("hidden");
      document.getElementById("client-dashboard").classList.add("hidden");
      document.getElementById("admin-dashboard").classList.remove("hidden");
    } else {
      tiersBox.classList.remove("hidden");
      document.getElementById("admin-dashboard").classList.add("hidden");
      document.getElementById("client-dashboard").classList.remove("hidden");
    }
  });

  window.handleSignUp = async (e) => {
    e.preventDefault();
    if (!checkRateLimit("signup", 5000)) return;
    const msgEl = document.getElementById("auth-msg");
    msgEl.textContent = "Creating account...";
    try {
      const kycRequired = getKycRequired();
      const name = sanitizeTextInput(document.getElementById("signup-name").value, 80);
      const email = sanitizeTextInput(document.getElementById("signup-email").value, 120).toLowerCase();
      const password = document.getElementById("signup-password").value;
      const phone = sanitizeTextInput(document.getElementById("signup-phone").value, 30);
      const address = sanitizeTextInput(document.getElementById("signup-address").value, 240);
      const rawPcCount = Number(document.getElementById("signup-pccount").value || 0);
      const qtyUpdated = rawPcCount >= MIN_USER_PC_QTY;
      const pcCount = qtyUpdated ? Math.min(200, rawPcCount) : 0;
      const referredBy = sanitizeTextInput(document.getElementById("signup-ref").value, 80);
      const idRef = kycRequired ? sanitizeTextInput(document.getElementById("signup-aadhaar").value, 32) : "";
      const proofFile = kycRequired ? document.getElementById("signup-proof").files[0] : null;
      const compressedProof = proofFile ? await compressImageOrFileToDataUrl(proofFile) : { dataUrl: "", fileName: "" };

      const cred = await createUserWithEmailAndPassword(auth, email, password);

      await setDoc(doc(db, "users", cred.user.uid), {
        name,
        email,
        phone,
        address,
        referredBy,
        idReference: idRef,
        proofBase64: compressedProof.dataUrl,
        proofFileName: compressedProof.fileName,
        selectedPlan: pcCount >= 10 ? "Enterprise & Cafe Bulk (10+ PCs)" : (pcCount >= MIN_USER_PC_QTY ? "Team Cloud PC (5 PCs)" : "Not Selected"),
        serviceStatus: "awaiting_payment",
        trialStatus: "eligible",
        sosReboot: false,
        partPaymentEnabled: false,
        partialPaidAmount: 0,
        nextPartPaymentDate: "",
        fullPaymentDate: "",
        installmentSchedule: [],
        paymentReceipts: [],
        currency: getVisitorCurrency(),
        rentAmount: 0,
        pcCount,
        pcQtyUpdated: qtyUpdated,
        discountPercent: 0,
        appliedPromoCode: "",
        totalDays: 30,
        startDate: "",
        expiryDate: "",
        specs: { cpu: "Pending Assignment", ram: "--", gpu: "--", storage: "--", notes: "--" },
        headscale: { ip: "--", port: "", user: "--", pass: "" },
        history: []
      });
      msgEl.textContent = "";
    } catch (err) {
      msgEl.textContent = err.message;
    }
  };

  window.handleSignIn = async (e) => {
    e.preventDefault();
    if (!checkRateLimit("signin", 3000)) return;
    const msgEl = document.getElementById("auth-msg");
    msgEl.textContent = "Signing in...";
    try {
      const email = sanitizeTextInput(document.getElementById("signin-email").value, 120).toLowerCase();
      const password = document.getElementById("signin-password").value;
      await signInWithEmailAndPassword(auth, email, password);
      msgEl.textContent = "";
    } catch (err) {
      msgEl.textContent = err.message;
    }
  };

  window.handleSignOut = () => signOut(auth);

  window.openForgotPasswordModal = () => {
    document.getElementById("fp-email").value = document.getElementById("signin-email").value.trim();
    document.getElementById("fp-status-msg").textContent = "";
    document.getElementById("forgot-pw-modal").classList.remove("hidden");
  };

  window.closeForgotPasswordModal = () => document.getElementById("forgot-pw-modal").classList.add("hidden");

  window.sendSecurePasswordReset = async () => {
    if (!checkRateLimit("pwreset", 15000)) return;
    const email = sanitizeTextInput(document.getElementById("fp-email").value, 120).toLowerCase();
    const statusEl = document.getElementById("fp-status-msg");
    if (!email) {
      statusEl.textContent = "Please enter your registered email address.";
      return;
    }
    statusEl.textContent = "Sending secure password reset link...";
    try {
      await sendPasswordResetEmail(auth, email);
      statusEl.textContent = `✅ If ${email} is registered, a secure password reset link has been sent to your inbox (check Spam/Junk too).`;
    } catch (err) {
      statusEl.textContent = "Could not send reset email: " + err.message;
    }
  };

  window.openChangePasswordModal = () => {
    document.getElementById("cp-current-pass").value = "";
    document.getElementById("cp-new-pass").value = "";
    document.getElementById("cp-confirm-pass").value = "";
    document.getElementById("cp-status-msg").textContent = "";
    document.getElementById("change-pw-modal").classList.remove("hidden");
  };

  window.closeChangePasswordModal = () => document.getElementById("change-pw-modal").classList.add("hidden");

  window.submitChangePassword = async () => {
    const activeUser = auth.currentUser;
    const curPass = document.getElementById("cp-current-pass").value;
    const newPass = document.getElementById("cp-new-pass").value;
    const confPass = document.getElementById("cp-confirm-pass").value;
    const statusEl = document.getElementById("cp-status-msg");

    if (!activeUser) return;
    if (!newPass || newPass.length < 8) {
      statusEl.textContent = "New password must be at least 8 characters for strong security.";
      return;
    }
    if (newPass !== confPass) {
      statusEl.textContent = "New password and confirmation do not match.";
      return;
    }

    statusEl.textContent = "Updating password...";
    try {
      if (curPass) {
        const cred = EmailAuthProvider.credential(activeUser.email, curPass);
        await reauthenticateWithCredential(activeUser, cred);
      }
      await updatePassword(activeUser, newPass);
      closeChangePasswordModal();
      notifyStatus("✅ Password changed successfully!");
    } catch (err) {
      if (err.code === "auth/requires-recent-login") {
        statusEl.textContent = "Please enter your Current Password above to re-authenticate and update.";
      } else {
        statusEl.textContent = "Could not update password: " + err.message;
      }
    }
  };

  window.showAuth = (mode) => {
    document.getElementById("tab-signin").classList.toggle("active", mode === "signin");
    document.getElementById("tab-signup").classList.toggle("active", mode === "signup");
    document.getElementById("form-signin").classList.toggle("hidden", mode !== "signin");
    document.getElementById("form-signup").classList.toggle("hidden", mode !== "signup");
  };

  window.togglePw = (id) => {
    const el = document.getElementById(id);
    el.type = el.type === "password" ? "text" : "password";
  };
}