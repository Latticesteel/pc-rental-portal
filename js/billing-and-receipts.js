import {
  doc,
  updateDoc,
  addDoc,
  collection,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  arrayUnion
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  db,
  auth,
  ADMIN_EMAIL,
  BIZ_EMAIL,
  UPI_ID,
  WA_IN,
  SMS_US,
  MIN_USER_PC_QTY,
  getVisitorCurrency,
  getCurrencySymbol,
  escapeHtml,
  sanitizeTextInput,
  renderDownloadLink,
  notifyStatus,
  formatCountdown,
  compressImageOrFileToDataUrl,
  registerListener,
  checkRateLimit
} from "./core-and-auth.js";

export function initBillingAndReceipts({
  getCurrentUser,
  getCurrentClientData,
  setCurrentClientData,
  getActivePromos,
  getDefaultTimerHours,
  shouldClientSeeTimer,
  showModal
}) {
  let appliedPromoCode = "";
  let promoExplicitlyCleared = false;
  let renewalReminderShown = false;

  function resetClientState() {
    appliedPromoCode = "";
    promoExplicitlyCleared = false;
    renewalReminderShown = false;
  }

  function findPromoByCode(code) {
    const normalized = sanitizeTextInput(code, 32).toUpperCase();
    if (!normalized) return null;
    return getActivePromos().find(
      (p) => p.active !== false && String(p.code || "").toUpperCase() === normalized
    ) || null;
  }

  function hasExistingService(u) {
    if (!u) return false;
    const st = u.serviceStatus || "";
    return st === "active" || !!u.expiryDate || Number(u.partialPaidAmount || 0) > 0;
  }

  function isUserQtyUpdated(u) {
    if (!u) return false;
    return Boolean(u.pcQtyUpdated) || Number(u.pcCount || 0) >= MIN_USER_PC_QTY;
  }

  function calcTotals(u, isAdminView = false, promoCodeOverride = null) {
    const rate = Number(u.rentAmount || 0);
    const rawQty = Number(u.pcCount || 0);
    const qty = isAdminView
      ? Math.max(MIN_USER_PC_QTY, rawQty || MIN_USER_PC_QTY)
      : (isUserQtyUpdated(u) ? Math.max(MIN_USER_PC_QTY, rawQty) : 0);
    const disc = Math.min(100, Math.max(0, Number(u.discountPercent || 0)));
    const subtotal = rate * qty;
    const discountAmt = Math.round((subtotal * disc) / 100);
    const afterAdminDisc = Math.max(0, subtotal - discountAmt);

    const codeToUse = promoCodeOverride !== null
      ? promoCodeOverride
      : (promoExplicitlyCleared ? "" : (appliedPromoCode || u.appliedPromoCode || ""));
    const promo = findPromoByCode(codeToUse);
    let promoDiscountAmt = 0;
    if (promo && afterAdminDisc > 0) {
      if (promo.type === "flat") {
        promoDiscountAmt = Math.min(afterAdminDisc, Math.max(0, Number(promo.value || 0)));
      } else {
        const pct = Math.min(100, Math.max(0, Number(promo.value || 0)));
        promoDiscountAmt = Math.round((afterAdminDisc * pct) / 100);
      }
    }

    const finalTotal = Math.max(0, afterAdminDisc - promoDiscountAmt);
    return { rate, qty, disc, subtotal, discountAmt, promo, promoDiscountAmt, finalTotal };
  }

  function syncPromoSelect() {
    const promoSelect = document.getElementById("client-promocode-select");
    if (!promoSelect) return;
    const curData = getCurrentClientData();
    const curCode = promoExplicitlyCleared ? "" : (appliedPromoCode || (curData && curData.appliedPromoCode) || "");
    const enabledPromos = getActivePromos().filter((p) => p.active !== false);
    promoSelect.innerHTML =
      `<option value="">-- No Promocode Selected --</option>` +
      enabledPromos
        .map((p) => {
          const desc = p.type === "flat" ? `Flat ${p.value} Off` : `${p.value}% Off`;
          const selected = String(p.code).toUpperCase() === String(curCode).toUpperCase() ? "selected" : "";
          return `<option value="${escapeHtml(p.code)}" ${selected}>${escapeHtml(p.code)} (${escapeHtml(desc)})</option>`;
        })
        .join("");
  }

  function renderClientTimerCard(d) {
    const timerCard = document.getElementById("client-hourly-timer-card");
    if (!timerCard) return;
    const defHrs = getDefaultTimerHours();
    if (shouldClientSeeTimer(d) && d.hourlyTimer && d.hourlyTimer.expiresAt) {
      const t = d.hourlyTimer;
      timerCard.classList.remove("hidden");
      document.getElementById("client-timer-machine").textContent = t.machineName || "Assigned Cloud PC";
      const expDateStr = new Date(t.expiresAt).toLocaleString();
      document.getElementById("client-timer-meta").textContent = `Cycle: ${t.hours || defHrs} Hours • Updated Renewal Timing: ${expDateStr}`;
      document.getElementById("client-digital-clock").textContent = formatCountdown(t.expiresAt - Date.now());
      const tMsg = `Hi Admin, I am ${d.name} (${d.email}). Please renew my ${t.hours || defHrs}-hour timer for Cloud PC: ${t.machineName || "Assigned Node"}.`;
      document.getElementById("client-timer-wa-btn").href = `https://wa.me/${WA_IN}?text=${encodeURIComponent(tMsg)}`;
      document.getElementById("client-timer-sms-btn").href = `sms:${SMS_US}?body=${encodeURIComponent(tMsg)}`;

      const msgBox = document.getElementById("client-timer-custom-msg");
      if (t.showMessage && t.customMessage && t.customMessage.trim()) {
        msgBox.textContent = "💬 Message from Admin: " + t.customMessage.trim();
        msgBox.classList.remove("hidden");
      } else {
        msgBox.classList.add("hidden");
      }
    } else {
      timerCard.classList.add("hidden");
    }
  }

  function renderClientBillingAndReceipts(d) {
    const sym = d.currency === "USD" ? "$" : "₹";
    if (!promoExplicitlyCleared && d.appliedPromoCode && !appliedPromoCode) {
      appliedPromoCode = String(d.appliedPromoCode).toUpperCase();
    }
    const existingService = hasExistingService(d);
    const qtyUpdated = isUserQtyUpdated(d);
    const { rate, qty, disc, subtotal, discountAmt, promo, promoDiscountAmt, finalTotal } = calcTotals(d, false);
    const partialPaid = Number(d.partialPaidAmount || 0);
    const balanceRem = Math.max(0, finalTotal - partialPaid);

    document.getElementById("disp-unit-rate").textContent = `${sym}${rate}/PC`;
    const pcQtyInp = document.getElementById("client-pc-qty");
    if (pcQtyInp && document.activeElement !== pcQtyInp) {
      pcQtyInp.value = qtyUpdated ? qty : 0;
    }

    const billLabelEl = document.getElementById("disp-bill-label");
    const totalEl = document.getElementById("disp-total-payable");
    const breakdownEl = document.getElementById("disp-calc-breakdown");

    if (!qtyUpdated && !existingService) {
      billLabelEl.textContent = "Billable Price (Default 0)";
      totalEl.textContent = `${sym}0`;
      breakdownEl.textContent = "Default 0 • Enter PC count (min 5) & click Update";
      document.getElementById("disp-discount-note").textContent = "Click Update after choosing PC count & promo";
    } else if (existingService && partialPaid > 0) {
      billLabelEl.textContent = "Balance Price Due";
      totalEl.textContent = `${sym}${balanceRem}`;
      breakdownEl.textContent = `Total: ${sym}${finalTotal} − Paid: ${sym}${partialPaid} = Balance ${sym}${balanceRem}`;
      document.getElementById("disp-discount-note").textContent = disc > 0 ? `🎉 ${disc}% Volume Discount Applied` : "Existing service balance";
    } else {
      billLabelEl.textContent = "Total Billable Value";
      totalEl.textContent = `${sym}${finalTotal}`;
      const breakdownParts = [`${qty} PC(s) × ${sym}${rate}`];
      if (disc > 0) breakdownParts.push(`-${disc}% (${sym}${discountAmt})`);
      if (promo && promoDiscountAmt > 0) breakdownParts.push(`Promo ${promo.code} (-${sym}${promoDiscountAmt})`);
      breakdownEl.textContent = breakdownParts.join(" • ");
      document.getElementById("disp-discount-note").textContent = disc > 0 ? `🎉 ${disc}% Volume Discount Applied` : "Updated per-PC rate";
    }

    const promoFeedback = document.getElementById("client-promo-feedback");
    if (promo) {
      promoFeedback.textContent = `✅ Promocode "${promo.code}" selected — Saves ${sym}${promoDiscountAmt}. Updated Billable Total: ${sym}${finalTotal}`;
    } else if (appliedPromoCode) {
      promoFeedback.textContent = `ℹ️ Code "${appliedPromoCode}" selected.`;
    } else {
      promoFeedback.textContent = "Select a promocode if available, then click Update on PC count to refresh the client price.";
    }

    const partEnabled = !!d.partPaymentEnabled;
    const schedule = Array.isArray(d.installmentSchedule) ? d.installmentSchedule : [];
    const instCard = document.getElementById("client-installment-card");
    const reqPartBtn = document.getElementById("btn-request-part-payment");

    if (existingService || partialPaid > 0 || d.nextPartPaymentDate || d.fullPaymentDate || schedule.length > 0 || (partEnabled && qtyUpdated)) {
      instCard.classList.remove("hidden");
      document.getElementById("inst-total-billable").textContent = `${sym}${finalTotal}`;
      document.getElementById("inst-partial-paid").textContent = `${sym}${partialPaid}`;
      document.getElementById("inst-balance-rem").textContent = `${sym}${balanceRem}`;
      document.getElementById("inst-next-date").textContent = d.nextPartPaymentDate || "--";
      document.getElementById("inst-full-date").textContent = d.fullPaymentDate || "--";

      const schedEl = document.getElementById("inst-schedule-list");
      if (schedule.length > 0) {
        schedEl.innerHTML = `<strong>Installment Schedule:</strong> ` + schedule.map((row) =>
          `<span class="badge badge-warn" style="margin:2px;">${escapeHtml(row.date || "--")}: ${escapeHtml(row.label || "Part")} (${sym}${row.amount || 0})${row.status ? " • " + escapeHtml(row.status) : ""}</span>`
        ).join(" ");
      } else {
        schedEl.innerHTML = "";
      }

      if (partEnabled) reqPartBtn.classList.remove("hidden");
      else reqPartBtn.classList.add("hidden");
    } else {
      instCard.classList.add("hidden");
    }

    const activePayAmt = (existingService && partialPaid > 0) ? balanceRem : finalTotal;
    const todayStr = new Date().toISOString().split("T")[0];
    document.getElementById("receipt-summary-date").textContent = `Date: ${todayStr}`;
    document.getElementById("receipt-summary-lines").innerHTML = `
      <div>• Client: <strong>${escapeHtml(d.name)}</strong> (${escapeHtml(d.email)})</div>
      <div>• Plan: <strong>${escapeHtml(d.selectedPlan || "Not Selected")}</strong> • Quantity: <strong>${qty} PC(s)</strong></div>
      <div>• Subtotal: ${sym}${subtotal}${disc > 0 ? ` • Discount: -${sym}${discountAmt}` : ""}${promoDiscountAmt > 0 ? ` • Promo (${escapeHtml(promo.code)}): -${sym}${promoDiscountAmt}` : ""}</div>
      <div>• <strong>${existingService && partialPaid > 0 ? "Balance Due" : "Total Billable"}: ${sym}${activePayAmt}</strong>${partialPaid > 0 ? ` (Paid: ${sym}${partialPaid} of ${sym}${finalTotal})` : ""}</div>
    `;

    const rcpts = Array.isArray(d.paymentReceipts) ? d.paymentReceipts : [];
    const rcptListEl = document.getElementById("client-uploaded-receipts-list");
    if (rcpts.length === 0) {
      rcptListEl.innerHTML = `<div style="color:var(--muted);">No payment receipts uploaded yet.</div>`;
    } else {
      rcptListEl.innerHTML = rcpts.map((r, i) => `
        <div class="spec-row">
          <div>
            <strong>Receipt #${i + 1}</strong> (${escapeHtml(r.date || "--")}) • <span class="badge badge-active">Locked Proof</span><br>
            <small style="color:var(--muted);">${escapeHtml(r.note || r.fileName || "Payment Receipt")} ${r.amount ? "• " + sym + r.amount : ""}</small>
          </div>
          ${renderDownloadLink(r.fileData, r.fileName || `Receipt_${i + 1}`, "⬇️ View/Download")}
        </div>`).join("");
    }

    document.getElementById("qr-amount-label").textContent = `₹${activePayAmt}`;
    document.getElementById("qr-qty-label").textContent = `${qty} PC(s)`;
    document.getElementById("usd-total-label").textContent = `$${activePayAmt} for ${qty} PC(s)`;

    if (d.currency === "USD") {
      document.getElementById("inr-upi-section").classList.add("hidden");
      document.getElementById("usd-pay-section").classList.remove("hidden");
    } else {
      document.getElementById("inr-upi-section").classList.remove("hidden");
      document.getElementById("usd-pay-section").classList.add("hidden");
      const upiUri = `upi://pay?pa=${UPI_ID}&pn=Lattice%20Cloud%20PC&am=${activePayAmt || ""}&cu=INR`;
      document.getElementById("upi-qr").src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(upiUri)}`;
    }

    const payText = `Hi admin, I am ${d.name} (${d.email}). Payment intimation for ${qty} Cloud PC(s), Amount: ${sym}${activePayAmt}${promo ? ` (Promo: ${promo.code})` : ""}. Please review my uploaded receipt & activate.`;
    document.getElementById("btn-wa-renew").href = `https://wa.me/${WA_IN}?text=${encodeURIComponent(payText)}`;
    document.getElementById("btn-sms-renew-us").href = `sms:${SMS_US}?body=${encodeURIComponent(payText)}`;
    document.getElementById("btn-email-renew").href = `mailto:${BIZ_EMAIL}?subject=${encodeURIComponent("Cloud PC Payment Intimation - " + d.name)}&body=${encodeURIComponent(payText)}`;
  }

  function loadClientDashboard(uid) {
    const unsubDoc = onSnapshot(doc(db, "users", uid), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      setCurrentClientData(d);
      const sym = d.currency === "USD" ? "$" : "₹";
      const { qty, finalTotal } = calcTotals(d, false);
      const sStatus = d.serviceStatus || (d.expiryDate ? "active" : "awaiting_payment");

      renderClientTimerCard(d);
      renderClientBillingAndReceipts(d);

      document.getElementById("disp-selected-tier").textContent = d.selectedPlan || (qty >= 10 ? "Enterprise & Cafe Bulk" : (qty >= MIN_USER_PC_QTY ? "Team Cloud PC" : "Default 0"));

      const vBadge = document.getElementById("verify-badge");
      const vAlert = document.getElementById("client-verify-alert");
      const reqBtn = document.getElementById("btn-request-service");
      const nudgeText = `Hi admin, I am ${d.name} (${d.email}). I have requested Cloud PC service activation for ${qty} PC(s) [${d.selectedPlan || "Team Cloud PC"}]. Please review and activate.`;
      document.getElementById("btn-wa-verify-nudge").href = `https://wa.me/${WA_IN}?text=${encodeURIComponent(nudgeText)}`;
      document.getElementById("btn-sms-verify-nudge").href = `sms:${SMS_US}?body=${encodeURIComponent(nudgeText)}`;

      if (sStatus === "active") {
        vBadge.className = "badge badge-active"; vBadge.textContent = "✅ Service Active";
        vAlert.classList.add("hidden");
      } else if (sStatus === "requested") {
        vBadge.className = "badge badge-warn"; vBadge.textContent = "🚀 Activation Requested";
        vAlert.classList.remove("hidden");
        document.getElementById("verify-alert-title").textContent = "🚀 Service Activation Requested — Awaiting Payment Confirmation";
        document.getElementById("verify-alert-desc").textContent = "Once your payment is received and approved by admin, your expiry countdown will start automatically from the approval date.";
        reqBtn.textContent = "✅ Request Sent";
        reqBtn.disabled = true;
      } else if (sStatus === "rejected") {
        vBadge.className = "badge badge-expired"; vBadge.textContent = "❌ Action Needed";
        vAlert.classList.remove("hidden");
        document.getElementById("verify-alert-title").textContent = "❌ Account Verification / Payment Issue";
        document.getElementById("verify-alert-desc").textContent = "Please contact admin via WhatsApp, SMS & Calls (+919790342116), SMS & Calls (+19547512404), or business@latticesteel.com.";
      } else {
        vBadge.className = "badge badge-warn"; vBadge.textContent = "⏳ Not Activated";
        vAlert.classList.remove("hidden");
        reqBtn.textContent = "🚀 Request Service Activation";
        reqBtn.disabled = false;
      }

      const trialBtn = document.getElementById("btn-book-trial");
      const trialSub = document.getElementById("client-trial-sub");
      if (d.trialStatus === "requested") {
        trialBtn.textContent = "⏳ 2-Hr Trial Requested";
        trialSub.textContent = "Your 2-Hour Free Trial request has been sent to admin. Follow up via WhatsApp/SMS (+919790342116) or SMS (+19547512404).";
      } else if (d.trialStatus === "completed") {
        trialBtn.textContent = "✅ 2-Hr Trial Completed";
        trialBtn.disabled = true;
        trialSub.textContent = "You have completed your 2-Hour Free Trial. Request service activation or pay below to start your plan!";
      } else {
        trialBtn.textContent = "🎁 Book Trial (WhatsApp)";
        trialBtn.disabled = false;
      }

      const sosBtn = document.getElementById("btn-sos-reboot");
      sosBtn.textContent = d.sosReboot ? "🚨 Reboot Alert Sent (Active)" : "🚨 Cloud PC Frozen / Need Reboot";

      const bar = document.getElementById("days-progress");
      const badge = document.getElementById("status-badge");
      const balText = document.getElementById("disp-balance-days");

      if (sStatus !== "active" || !d.expiryDate) {
        badge.className = "badge badge-warn";
        badge.textContent = isUserQtyUpdated(d) ? `${qty} PC(s) Selected` : "Default: 0 PCs";
        balText.textContent = "--";
        balText.style.color = "var(--muted)";
        document.getElementById("disp-period-sub").textContent = `${d.totalDays || 30} days from approval date`;
        document.getElementById("disp-start").textContent = "Not Started";
        document.getElementById("disp-expiry").textContent = "Starts After Payment";
        bar.style.width = "0%";
      } else {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const exp = new Date(d.expiryDate); exp.setHours(0, 0, 0, 0);
        const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
        const balanceDays = Math.max(0, diffDays);
        const totalDays = d.totalDays || 30;
        const pct = Math.min(100, Math.max(0, (balanceDays / totalDays) * 100));

        balText.textContent = `${balanceDays} Days`;
        document.getElementById("disp-period-sub").textContent = `Out of ${totalDays} Days`;
        document.getElementById("disp-start").textContent = d.startDate || "--";
        document.getElementById("disp-expiry").textContent = d.expiryDate;
        bar.style.width = `${pct}%`;

        if (diffDays <= 0) {
          badge.className = "badge badge-expired"; badge.textContent = "Expired — Renew Now";
          bar.style.background = "var(--danger)"; balText.style.color = "var(--danger)";
          if (!renewalReminderShown) {
            renewalReminderShown = true;
            showModal("🚨 Service Expired", `Hi ${d.name}, your Cloud PC plan (${qty} PC(s)) expired on ${d.expiryDate}. Please pay ${sym}${finalTotal} and intimate admin via WhatsApp, SMS & Calls (+919790342116), SMS & Calls (+19547512404), or ${BIZ_EMAIL}.`);
          }
        } else if (diffDays <= 5) {
          badge.className = "badge badge-warn"; badge.textContent = `Expiring in ${diffDays} Days`;
          bar.style.background = "var(--warning)"; balText.style.color = "var(--warning)";
          if (!renewalReminderShown) {
            renewalReminderShown = true;
            showModal("⏳ Renewal Reminder", `Hi ${d.name}, only ${diffDays} day(s) left on your plan for ${qty} PC(s) (Expires: ${d.expiryDate}). Total renewal: ${sym}${finalTotal}.`);
          }
        } else {
          badge.className = "badge badge-active"; badge.textContent = "Active";
          bar.style.background = "var(--success)"; balText.style.color = "var(--success)";
        }
      }

      const s = d.specs || {};
      document.getElementById("spec-cpu").textContent = s.cpu || "Pending Assignment";
      document.getElementById("spec-ram").textContent = s.ram || "--";
      document.getElementById("spec-gpu").textContent = s.gpu || "--";
      document.getElementById("spec-storage").textContent = s.storage || "--";
      document.getElementById("spec-notes").textContent = s.notes || "--";

      const hs = d.headscale || {};
      document.getElementById("hs-ip").textContent = hs.ip || "--";
      const portEl = document.getElementById("hs-port");
      portEl.dataset.port = hs.port || "";
      if (portEl.textContent !== "XXXX") {
        portEl.textContent = hs.port || "XXXX";
      }
      document.getElementById("hs-user").textContent = hs.user || "--";
      const passEl = document.getElementById("hs-pass");
      passEl.dataset.secret = hs.pass || "";
      passEl.textContent = hs.pass ? "••••••••" : "--";

      const histBody = document.getElementById("client-history-tbody");
      const hist = d.history || [];
      document.getElementById("hist-count").textContent = hist.length;
      if (hist.length === 0) {
        histBody.innerHTML = `<tr><td colspan="5" style="color:var(--muted);">No past payments or trials recorded yet.</td></tr>`;
      } else {
        histBody.innerHTML = hist.slice().reverse().map((h) => `
          <tr>
            <td>${escapeHtml(h.date)}</td>
            <td><strong>${escapeHtml(h.label || `${h.days}d Plan`)}</strong></td>
            <td>${h.pcCount || 0} PC</td>
            <td><strong>${sym}${h.amount || 0}</strong></td>
            <td>${escapeHtml(h.newExpiry || "--")}</td>
          </tr>`).join("");
      }
    });

    const q = query(collection(db, "messages"), where("uid", "==", uid));
    const unsubMsgs = onSnapshot(q, (snap) => {
      const list = document.getElementById("client-msg-list");
      list.innerHTML = "";
      snap.forEach((docSnap) => {
        const m = docSnap.data();
        list.innerHTML += `
          <div class="msg-item">
            <div><strong>${m.text === "[Admin Direct Notice]" ? "Admin Notice" : "You"}:</strong> ${escapeHtml(m.text === "[Admin Direct Notice]" ? m.reply : m.text)}</div>
            ${m.text !== "[Admin Direct Notice]" && m.reply ? `<div class="msg-reply"><strong>Admin's Reply:</strong> ${escapeHtml(m.reply)}</div>` : (m.text !== "[Admin Direct Notice]" ? `<div style="font-size:0.76rem; color:var(--muted); margin-top:4px;">Awaiting reply...</div>` : "")}
          </div>`;
      });
    });

    registerListener(unsubDoc);
    registerListener(unsubMsgs);
  }

  window.quickUsePromoCode = async (code) => {
    promoExplicitlyCleared = false;
    appliedPromoCode = sanitizeTextInput(code, 32).toUpperCase();
    const inp = document.getElementById("client-promocode-input");
    if (inp) inp.value = appliedPromoCode;
    const u = auth.currentUser;
    if (u && u.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      await updateDoc(doc(db, "users", u.uid), { appliedPromoCode }).catch(() => {});
    }
    syncPromoSelect();
    const cur = getCurrentClientData();
    if (cur) renderClientBillingAndReceipts(cur);
    notifyStatus(`Promocode ${appliedPromoCode} selected! Click Update on PC count to refresh client price.`);
  };

  window.applySelectedPromocode = async () => {
    const sel = document.getElementById("client-promocode-select").value;
    appliedPromoCode = sanitizeTextInput(sel, 32).toUpperCase();
    promoExplicitlyCleared = !appliedPromoCode;
    document.getElementById("client-promocode-input").value = appliedPromoCode;
    const u = auth.currentUser;
    if (u && u.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      await updateDoc(doc(db, "users", u.uid), { appliedPromoCode }).catch(() => {});
    }
    const cur = getCurrentClientData();
    if (cur) renderClientBillingAndReceipts(cur);
    notifyStatus(appliedPromoCode ? `Promocode ${appliedPromoCode} selected. Click Update to refresh price.` : "Promocode cleared.");
  };

  window.applyTypedPromocode = async () => {
    const typed = sanitizeTextInput(document.getElementById("client-promocode-input").value, 32).toUpperCase();
    if (!typed) {
      notifyStatus("Enter a promocode first.");
      return;
    }
    const match = findPromoByCode(typed);
    if (!match) {
      notifyStatus(`Promocode "${typed}" is invalid or inactive.`);
      return;
    }
    promoExplicitlyCleared = false;
    appliedPromoCode = match.code.toUpperCase();
    const u = auth.currentUser;
    if (u && u.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      await updateDoc(doc(db, "users", u.uid), { appliedPromoCode }).catch(() => {});
    }
    syncPromoSelect();
    const cur = getCurrentClientData();
    if (cur) renderClientBillingAndReceipts(cur);
    notifyStatus(`Promocode ${appliedPromoCode} selected. Click Update to apply to client price!`);
  };

  window.clearAppliedPromocode = async () => {
    appliedPromoCode = "";
    promoExplicitlyCleared = true;
    document.getElementById("client-promocode-select").value = "";
    document.getElementById("client-promocode-input").value = "";
    const u = auth.currentUser;
    if (u && u.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      await updateDoc(doc(db, "users", u.uid), { appliedPromoCode: "" }).catch(() => {});
    }
    const cur = getCurrentClientData();
    if (cur) renderClientBillingAndReceipts(cur);
    notifyStatus("Promocode cleared.");
  };

  window.selectRentalTier = async (planName, suggestedQty, suggestedDays) => {
    const qty = Math.max(MIN_USER_PC_QTY, suggestedQty);
    const u = auth.currentUser;
    if (u && u.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      await updateDoc(doc(db, "users", u.uid), {
        pcCount: qty,
        pcQtyUpdated: true
      });
      notifyStatus(`Applied ${qty} Cloud PCs (min. 5 users)! Price updated.`);
    } else {
      window.showAuth("signup");
      document.getElementById("signup-pccount").value = qty;
      document.getElementById("auth-section").scrollIntoView({ behavior: "smooth" });
      document.getElementById("auth-msg").textContent = `Selected: ${planName} (min. 5 users). Complete your free sign-up below to continue!`;
    }
  };

  window.uploadUserPaymentReceipt = async () => {
    if (!checkRateLimit("uploadReceipt", 5000)) return;
    const activeUser = getCurrentUser();
    const clientData = getCurrentClientData();
    if (!activeUser || !clientData) return;
    const fileInp = document.getElementById("user-receipt-file");
    const noteInp = document.getElementById("user-receipt-note");
    const file = fileInp.files[0];
    const note = sanitizeTextInput(noteInp.value, 160);

    if (!file && !note) {
      notifyStatus("Please attach a payment receipt file or enter a payment reference.");
      return;
    }

    try {
      const compressed = await compressImageOrFileToDataUrl(file);
      const { finalTotal } = calcTotals(clientData, false);
      const entry = {
        id: "rcpt_" + Date.now(),
        date: new Date().toISOString().split("T")[0],
        uploadedBy: "Client (" + sanitizeTextInput(clientData.name || activeUser.email, 60) + ")",
        amount: finalTotal,
        note: note || (compressed.fileName || "Payment Proof"),
        fileName: compressed.fileName,
        fileData: compressed.dataUrl
      };
      await updateDoc(doc(db, "users", activeUser.uid), {
        paymentReceipts: arrayUnion(entry)
      });
      fileInp.value = "";
      noteInp.value = "";
      notifyStatus(compressed.wasCompressed
        ? "✅ Image compressed & receipt submitted! Locked for proof and visible to admin."
        : "✅ Receipt submitted! Locked for proof and visible to admin.");
    } catch (err) {
      notifyStatus("Upload error: " + err.message);
    }
  };

  window.openPartPaymentRequestModal = () => {
    const clientData = getCurrentClientData();
    if (!clientData || !clientData.partPaymentEnabled) {
      notifyStatus("Part payment request is currently disabled by admin for your account.");
      return;
    }
    document.getElementById("req-part-amt").value = "";
    document.getElementById("req-part-date").value = clientData.nextPartPaymentDate || "";
    document.getElementById("req-part-note").value = "";
    document.getElementById("client-partpay-modal").classList.remove("hidden");
  };

  window.closePartPaymentRequestModal = () => document.getElementById("client-partpay-modal").classList.add("hidden");

  window.submitPartPaymentRequest = async () => {
    if (!checkRateLimit("partPayReq", 5000)) return;
    const activeUser = getCurrentUser();
    const clientData = getCurrentClientData();
    if (!activeUser || !clientData) return;
    const amt = Number(document.getElementById("req-part-amt").value || 0);
    const nextDate = sanitizeTextInput(document.getElementById("req-part-date").value, 20);
    const note = sanitizeTextInput(document.getElementById("req-part-note").value, 160);
    if (amt <= 0) {
      notifyStatus("Enter a valid part payment amount.");
      return;
    }
    const reqObj = {
      amount: amt,
      nextDate,
      note,
      requestedAt: new Date().toISOString().split("T")[0],
      status: "Pending Admin Approval"
    };
    await updateDoc(doc(db, "users", activeUser.uid), { partPaymentRequest: reqObj });
    await addDoc(collection(db, "messages"), {
      uid: activeUser.uid,
      userName: sanitizeTextInput(clientData.name, 80),
      text: `[Part Payment Request] Amount: ${amt}, Next Date: ${nextDate || "N/A"}${note ? " — " + note : ""}`,
      reply: "",
      createdAt: serverTimestamp()
    });
    window.closePartPaymentRequestModal();
    notifyStatus("✅ Part payment request sent to admin!");
  };

  window.requestServiceActivation = async () => {
    if (!checkRateLimit("reqActivate", 4000)) return;
    const activeUser = getCurrentUser();
    const clientData = getCurrentClientData();
    if (!activeUser || !clientData) return;
    await updateDoc(doc(db, "users", activeUser.uid), { serviceStatus: "requested" });
    const qty = Math.max(MIN_USER_PC_QTY, Number(clientData.pcCount || MIN_USER_PC_QTY));
    const msg = `🚀 SERVICE ACTIVATION REQUEST:\nName: ${clientData.name}\nEmail: ${clientData.email}\nPlan: ${clientData.selectedPlan || "Team Cloud PC"}\nCloud PC Count: ${qty}\nPlease confirm payment and activate my plan.`;
    window.open(`https://wa.me/${WA_IN}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  };

  window.updateClientPcQty = async () => {
    const activeUser = getCurrentUser();
    const clientData = getCurrentClientData();
    if (!activeUser || !clientData) return;
    const entered = Number(document.getElementById("client-pc-qty").value || 0);
    if (entered < MIN_USER_PC_QTY) {
      notifyStatus(`Minimum ${MIN_USER_PC_QTY} users/PCs required per subscription (default is 0).`);
      return;
    }
    const newQty = Math.min(200, Math.floor(entered));
    const codeToSave = promoExplicitlyCleared ? "" : (appliedPromoCode || String(clientData.appliedPromoCode || "").toUpperCase());
    await updateDoc(doc(db, "users", activeUser.uid), {
      pcCount: newQty,
      pcQtyUpdated: true,
      appliedPromoCode: codeToSave
    });
    notifyStatus(`Updated to ${newQty} Cloud PC(s)${codeToSave ? " with promo " + codeToSave : ""}. Price updated!`);
  };

  window.bookSignedUpFreeTrial = async (channel) => {
    if (!checkRateLimit("bookTrial", 4000)) return;
    const activeUser = getCurrentUser();
    const clientData = getCurrentClientData();
    if (!activeUser || !clientData) return;
    const todayStr = new Date().toISOString().split("T")[0];
    const qty = Math.max(MIN_USER_PC_QTY, Number(clientData.pcCount || MIN_USER_PC_QTY));
    if (clientData.trialStatus !== "requested") {
      await updateDoc(doc(db, "users", activeUser.uid), {
        trialStatus: "requested",
        history: arrayUnion({
          date: todayStr,
          label: "🎁 2-Hour Free Trial Requested",
          pcCount: qty,
          amount: 0,
          days: 0,
          newExpiry: clientData.expiryDate || "Trial Only"
        })
      });
    }
    const msg = `🎁 2-HOUR FREE TRIAL REQUEST:\nName: ${clientData.name}\nEmail: ${clientData.email}\nCloud PC Count: ${qty}\nPlease share my 2-hour trial Headscale credentials.`;
    if (channel === "sms") {
      window.location.href = `sms:${SMS_US}?body=${encodeURIComponent(msg)}`;
    } else {
      window.open(`https://wa.me/${WA_IN}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
    }
  };

  window.triggerRebootSOS = async () => {
    if (!checkRateLimit("sosReboot", 10000)) return;
    const activeUser = getCurrentUser();
    const clientData = getCurrentClientData();
    if (!activeUser || !clientData) return;
    await updateDoc(doc(db, "users", activeUser.uid), { sosReboot: true });
    const hs = clientData.headscale || {};
    const sosMsg = `🚨 URGENT REBOOT REQUEST: Hi admin, I am ${clientData.name} (${clientData.email}). My Cloud PC (Headscale IP: ${hs.ip || "N/A"}) needs a reboot.`;
    window.open(`https://wa.me/${WA_IN}?text=${encodeURIComponent(sosMsg)}`, "_blank", "noopener,noreferrer");
  };

  window.submitRequirement = async (e) => {
    e.preventDefault();
    if (!checkRateLimit("submitReq", 4000)) return;
    const activeUser = getCurrentUser();
    const clientData = getCurrentClientData();
    const input = document.getElementById("req-input");
    const text = sanitizeTextInput(input.value, 500);
    if (!text || !activeUser) return;
    const userName = sanitizeTextInput(clientData ? clientData.name : activeUser.email, 80);

    await addDoc(collection(db, "messages"), {
      uid: activeUser.uid, userName, text, reply: "", createdAt: serverTimestamp()
    });

    const pingMsg = `Hi admin, I posted a requirement on Lattice Cloud PC:\nName: ${userName}\nRequest: ${text}`;
    document.getElementById("post-msg-wa-link").href = `https://wa.me/${WA_IN}?text=${encodeURIComponent(pingMsg)}`;
    document.getElementById("post-msg-sms-link").href = `sms:${SMS_US}?body=${encodeURIComponent(pingMsg)}`;
    document.getElementById("post-msg-wa-prompt").classList.remove("hidden");
    input.value = "";
    notifyStatus("Requirement posted!");
  };

  window.toggleHsPort = () => {
    const el = document.getElementById("hs-port");
    const btn = document.getElementById("btn-toggle-port");
    if (el.textContent === "XXXX") {
      el.textContent = el.dataset.port || "(Not Set)";
      if (btn) btn.textContent = "Hide Port";
    } else {
      el.textContent = "XXXX";
      if (btn) btn.textContent = "Show Port";
    }
  };

  window.copyHsPort = () => {
    const portVal = document.getElementById("hs-port").dataset.port;
    if (portVal) window.copyText(portVal, "Headscale Port copied!");
    else notifyStatus("No port assigned yet.");
  };

  window.toggleHsPass = () => {
    const el = document.getElementById("hs-pass");
    if (!el.dataset.secret) return;
    el.textContent = el.textContent === "••••••••" ? el.dataset.secret : "••••••••";
  };

  window.copyHsPass = () => {
    const sec = document.getElementById("hs-pass").dataset.secret;
    if (sec) window.copyText(sec, "Access Password copied!");
  };

  window.copyElem = (id) => window.copyText(document.getElementById(id).textContent, "Copied to clipboard!");

  window.copyText = (txt, msg) => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).catch(() => {});
    }
    notifyStatus(msg);
  };

  window.sharePortal = () => {
    const url = window.location.origin + window.location.pathname;
    const text = `Check out Lattice Cloud PC — High-speed Cloud PCs via Headscale for 3D, AI, Video & Gaming (min. 5 users, BYOL)! WhatsApp, SMS & Calls: +919790342116 | SMS & Calls: +19547512404 | Email: ${BIZ_EMAIL} | ${url}`;
    if (navigator.share) {
      navigator.share({ title: "Lattice Cloud PC", text, url }).catch(() => {});
    } else {
      window.copyText(text, "Share link & details copied to clipboard!");
    }
  };

  window.shareClientReferral = () => {
    const clientData = getCurrentClientData();
    const refName = clientData ? clientData.name : "Client";
    const baseUrl = window.location.origin + window.location.pathname;
    const refUrl = `${baseUrl}?ref=${encodeURIComponent(refName)}`;
    const msg = `Hey! I use Lattice Cloud PC via Headscale for 3D, AI, video & gaming workloads (min. 5 users, BYOL). Join with my referral link: ${refUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  };

  window.sendCustomQuote = (channel) => {
    const curr = getVisitorCurrency();
    const sym = getCurrencySymbol(curr);
    const cpu = document.getElementById("q-cpu").value;
    const ram = document.getElementById("q-ram").value;
    const gpu = document.getElementById("q-gpu").value;
    const dur = document.getElementById("q-dur").value;
    const soft = sanitizeTextInput(document.getElementById("q-soft").value, 200) || "BYOL 3D / AI / Video / Games";
    const msg =
      `Hi admin, I want a quote for a Custom Cloud PC Plan (min. 5 users, BYOL):\n` +
      `• Billing Currency: ${curr} (${sym})\n` +
      `• CPU: ${cpu}\n` +
      `• RAM: ${ram}\n` +
      `• GPU: ${gpu}\n` +
      `• Plan: ${dur}\n` +
      `• Software/Games: ${soft}`;

    if (channel === "sms_us") {
      window.location.href = `sms:${SMS_US}?body=${encodeURIComponent(msg)}`;
    } else if (channel === "email") {
      window.location.href = `mailto:${BIZ_EMAIL}?subject=${encodeURIComponent("Custom Cloud PC Plan Quote (Min. 5 Users)")}&body=${encodeURIComponent(msg)}`;
    } else {
      window.open(`https://wa.me/${WA_IN}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
    }
  };

  window.handleLandingTrialClick = () => {
    window.showAuth("signup");
    document.getElementById("auth-section").scrollIntoView({ behavior: "smooth" });
    document.getElementById("auth-msg").textContent = "🎁 Create your free account above to unlock your 2-Hour Free Trial booking button!";
  };

  return {
    resetClientState,
    calcTotals,
    syncPromoSelect,
    renderClientTimerCard,
    renderClientBillingAndReceipts,
    loadClientDashboard
  };
}