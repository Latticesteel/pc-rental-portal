import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  orderBy,
  onSnapshot,
  arrayUnion,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  db,
  ADMIN_EMAIL,
  WA_IN,
  MIN_USER_PC_QTY,
  escapeHtml,
  sanitizeTextInput,
  renderDownloadLink,
  notifyStatus,
  formatCountdown,
  compressImageOrFileToDataUrl,
  registerListener
} from "./core-and-auth.js";

const TIMER_THRESHOLDS = [
  { key: "24h", mins: 24 * 60, label: "24 Hours Before Expiry" },
  { key: "12h", mins: 12 * 60, label: "12 Hours Before Expiry" },
  { key: "8h",  mins: 8 * 60,  label: "8 Hours Before Expiry" },
  { key: "4h",  mins: 4 * 60,  label: "4 Hours Before Expiry" },
  { key: "2h",  mins: 2 * 60,  label: "2 Hours Before Expiry" },
  { key: "1h",  mins: 1 * 60,  label: "1 Hour Before Expiry" },
  { key: "30m", mins: 30,      label: "30 Min Before Expiry" },
  { key: "15m", mins: 15,      label: "15 Min Before Expiry" },
  { key: "exp", mins: 0,       label: "EXPIRED (Due for Renewal)" }
];

export function initTimersAndAdmin({
  getCurrentUser,
  getCurrentClientData,
  getDefaultTimerHours,
  setDefaultTimerHours,
  getActiveOffers,
  setActiveOffers,
  getActivePromos,
  setActivePromos,
  calcTotals,
  shouldClientSeeTimer,
  showModal,
  closeModal,
  onOffersOrPromosUpdated
}) {
  let cachedClients = {};
  let draftInstallmentRows = [];
  let modalRenewTargetUid = null;

  function resetAdminCache() {
    cachedClients = {};
    draftInstallmentRows = [];
    modalRenewTargetUid = null;
  }

  function startTickers() {
    setInterval(() => {
      const now = Date.now();
      const curUser = getCurrentUser();
      const curClient = getCurrentClientData();

      if (curClient && shouldClientSeeTimer(curClient)) {
        const t = curClient.hourlyTimer;
        const remMs = t.expiresAt - now;
        const clockEl = document.getElementById("client-digital-clock");
        if (clockEl) {
          clockEl.textContent = formatCountdown(remMs);
          if (remMs <= 0) {
            clockEl.className = "digital-clock expired";
          } else if (remMs <= 4 * 3600 * 1000) {
            clockEl.className = "digital-clock warn";
          } else {
            clockEl.className = "digital-clock";
          }
        }
      }

      if (curUser && curUser.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        Object.entries(cachedClients).forEach(([uid, u]) => {
          const t = u.hourlyTimer;
          if (!t || !t.active || !t.expiresAt) return;

          const remMs = t.expiresAt - now;
          const cell = document.getElementById(`admin-timer-cell-${uid}`);
          if (cell) {
            const remHrs = (remMs / 3600000).toFixed(1);
            const remDays = (remMs / 86400000).toFixed(2);
            const expStr = new Date(t.expiresAt).toLocaleString();
            cell.innerHTML = remMs <= 0
              ? `<strong style="color:var(--danger);">EXPIRED — Due for Renewal</strong><br><small style="color:var(--muted);">Renewal: ${escapeHtml(expStr)}</small>`
              : `<strong style="color:#22d3ee; font-family:monospace;">${formatCountdown(remMs)}</strong><br><small style="color:var(--muted);">Balance: ${remHrs}h (${remDays}d) • Renewal: ${escapeHtml(expStr)}</small>`;
          }

          const remMins = remMs / 60000;
          const fired = t.notifiedMilestones || {};
          for (const step of TIMER_THRESHOLDS) {
            if (remMins <= step.mins && !fired[step.key]) {
              fired[step.key] = true;
              u.hourlyTimer.notifiedMilestones = fired;
              updateDoc(doc(db, "users", uid), { [`hourlyTimer.notifiedMilestones.${step.key}`]: true }).catch(() => {});

              const mLabel = t.machineName || u.name;
              const remHrsTxt = (remMs / 3600000).toFixed(1);
              const alertMsg = `⏱️ TIMER ALERT [${step.label}]\n\n• User: ${u.name} (${uid})\n• Cloud PC / ID: ${mLabel}\n• Cycle: ${t.hours} Hours\n• Remaining: ${remMs <= 0 ? "EXPIRED — Renew Now!" : `${formatCountdown(remMs)} (${remHrsTxt} hrs)`}`;
              const waForward = `https://wa.me/${WA_IN}?text=${encodeURIComponent(alertMsg)}`;

              modalRenewTargetUid = uid;
              showModal(`⏱️ ${t.hours}h Timer Alert: ${step.label}`, alertMsg, waForward, uid);
              break;
            }
          }
        });
      }
    }, 1000);
  }

  function renderAdminOffersAndPromosLists() {
    const offers = getActiveOffers();
    const promos = getActivePromos();
    const oList = document.getElementById("admin-offers-list");
    const pList = document.getElementById("admin-promos-list");

    if (oList) {
      oList.innerHTML = offers.length === 0
        ? `<small style="color:var(--muted);">No offers saved yet.</small>`
        : offers.map((o, idx) => `
          <div class="spec-row">
            <div>
              <strong>${escapeHtml(o.title)}</strong> <span class="badge ${o.active !== false ? 'badge-active' : 'badge-warn'}">${o.active !== false ? 'Active' : 'Hidden'}</span><br>
              <small style="color:var(--muted);">${escapeHtml(o.description)}</small>
            </div>
            <div style="display:flex; gap:4px;">
              <button type="button" class="btn-outline btn-sm" onclick="editOfferItem(${idx})">Edit</button>
              <button type="button" class="btn-danger btn-sm" onclick="deleteOfferItem(${idx})">Del</button>
            </div>
          </div>`).join("");
    }

    if (pList) {
      pList.innerHTML = promos.length === 0
        ? `<small style="color:var(--muted);">No promocodes saved yet.</small>`
        : promos.map((p, idx) => {
          const vTxt = p.type === "flat" ? `Flat ${p.value}` : `${p.value}%`;
          return `
            <div class="spec-row">
              <div>
                <strong class="promo-chip-code">${escapeHtml(p.code)}</strong> <strong>(${escapeHtml(vTxt)})</strong>
                <span class="badge ${p.active !== false ? 'badge-active' : 'badge-warn'}">${p.active !== false ? 'Active' : 'Off'}</span><br>
                <small style="color:var(--muted);">${escapeHtml(p.note || "")}</small>
              </div>
              <div style="display:flex; gap:4px;">
                <button type="button" class="btn-outline btn-sm" onclick="editPromoItem(${idx})">Edit</button>
                <button type="button" class="btn-danger btn-sm" onclick="deletePromoItem(${idx})">Del</button>
              </div>
            </div>`;
        }).join("");
    }
  }

  function loadAdminPanel() {
    renderAdminOffersAndPromosLists();

    const unsubUsers = onSnapshot(collection(db, "users"), (snap) => {
      const tbody = document.getElementById("admin-users-tbody");
      const timersTbody = document.getElementById("admin-timers-tbody");
      const timerSelect = document.getElementById("timer-target-uid");
      const prevSelectedUid = timerSelect.value;
      const defHrs = getDefaultTimerHours();

      tbody.innerHTML = "";
      timersTbody.innerHTML = "";
      timerSelect.innerHTML = `<option value="">-- Select User / ID --</option>`;
      cachedClients = {};

      let reqCount = 0;
      let trialCount = 0;
      let sosCount = 0;
      let userCount = 0;

      snap.forEach((docSnap) => {
        const u = docSnap.data();
        const uid = docSnap.id;
        if ((u.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase()) return;
        cachedClients[uid] = u;
        userCount++;

        const t = u.hourlyTimer || {};
        const hs = u.headscale || {};
        const mLabel = t.machineName ? ` [${t.machineName}]` : "";
        timerSelect.innerHTML += `<option value="${uid}">${escapeHtml(u.name)}${escapeHtml(mLabel)} (${escapeHtml(uid.slice(0, 7))})</option>`;

        const remMs = t.expiresAt ? (t.expiresAt - Date.now()) : null;
        const visLabel = t.visibility === "show" ? "Shown to User" : t.visibility === "hide" ? "Hidden from User" : "Auto (Active/All)";
        const msgStatus = (t.showMessage && t.customMessage)
          ? `<span class="badge badge-active">Live</span> <small>${escapeHtml(t.customMessage)}</small>`
          : `<span class="badge badge-warn">No Active Msg</span>`;

        const liveTimeHtml = !t.expiresAt
          ? `<span style="color:var(--muted);">Not Started</span>`
          : remMs <= 0
            ? `<strong style="color:var(--danger);">EXPIRED — Due for Renewal</strong><br><small style="color:var(--muted);">Renewal: ${escapeHtml(new Date(t.expiresAt).toLocaleString())}</small>`
            : `<strong style="color:#22d3ee; font-family:monospace;">${formatCountdown(remMs)}</strong><br><small style="color:var(--muted);">Balance: ${(remMs / 3600000).toFixed(1)}h (${(remMs / 86400000).toFixed(2)}d) • Renewal: ${escapeHtml(new Date(t.expiresAt).toLocaleString())}</small>`;

        timersTbody.innerHTML += `
          <tr>
            <td><strong>${escapeHtml(u.name)}</strong><br><small style="color:var(--muted);">PC/ID: ${escapeHtml(t.machineName || hs.ip || uid.slice(0, 8))}</small></td>
            <td><strong>${t.hours || defHrs}h</strong> (${t.active ? "Running" : "Idle"})<br><small style="color:#93c5fd;">${visLabel}</small></td>
            <td id="admin-timer-cell-${uid}">${liveTimeHtml}</td>
            <td>
              <div style="margin-bottom:4px;">${msgStatus}</div>
              <div style="display:flex; gap:4px;">
                <input type="text" id="row-user-msg-${uid}" value="${escapeHtml(t.customMessage || "")}" placeholder="Message to user..." style="padding:4px 7px; font-size:0.78rem;" />
                <button type="button" class="btn-whatsapp btn-sm" onclick="sendRowMessageToUser('${uid}')">Send Msg</button>
              </div>
            </td>
            <td>
              <div style="display:flex; gap:4px; flex-wrap:wrap;">
                <button type="button" class="btn-primary btn-sm" onclick="pickUserForTimer('${uid}')">Update Time</button>
                <button type="button" class="btn-warn btn-sm" onclick="resetSelectedUserTimer('${uid}')">Reset Time</button>
                <button type="button" class="btn-danger btn-sm" onclick="stopUserTimer('${uid}')">Stop</button>
              </div>
            </td>
          </tr>`;

        const sStatus = u.serviceStatus || (u.expiryDate ? "active" : "awaiting_payment");
        if (sStatus === "requested" || sStatus === "awaiting_payment") reqCount++;
        if (u.trialStatus === "requested") trialCount++;
        if (u.sosReboot) sosCount++;

        const sym = u.currency === "USD" ? "$" : "₹";
        const { rate, qty, disc, finalTotal } = calcTotals(u, true);
        const s = u.specs || {};
        const partOn = !!u.partPaymentEnabled;
        const partialPaid = Number(u.partialPaidAmount || 0);
        const rcptCount = Array.isArray(u.paymentReceipts) ? u.paymentReceipts.length : 0;

        let statusHtml = "";
        if (sStatus === "active") statusHtml = `<span class="badge badge-active">✅ Active</span>`;
        else if (sStatus === "requested") statusHtml = `<span class="badge badge-warn">🚀 Service Requested</span>`;
        else if (sStatus === "rejected") statusHtml = `<span class="badge badge-expired">❌ Rejected</span>`;
        else statusHtml = `<span class="badge badge-warn">⏳ Awaiting Payment</span>`;

        const trialBadge = u.trialStatus === "requested"
          ? `<div style="margin-top:4px;"><span class="badge badge-warn">🎁 2-HR TRIAL REQ</span> <button type="button" class="btn-success btn-sm" onclick="markTrialDone('${uid}')">Done</button></div>`
          : u.trialStatus === "completed"
          ? `<div style="margin-top:4px;"><span class="badge badge-active">Trial Done</span></div>`
          : "";

        const sosBadge = u.sosReboot
          ? `<div style="margin-top:4px;"><span class="badge badge-expired">🚨 REBOOT NEEDED</span> <button type="button" class="btn-outline btn-sm" onclick="clearSos('${uid}')">Clear</button></div>`
          : "";

        let expiryControlHtml = "";
        if (sStatus !== "active" || !u.expiryDate) {
          expiryControlHtml = `
            <small style="color:var(--warning);">No expiry set yet</small><br>
            <button type="button" class="btn-success btn-sm" style="margin-top:4px;" onclick="approvePaymentAndStart30('${uid}')">✅ Approve Paid &amp; Start 30d</button>
          `;
        } else {
          const exp = new Date(u.expiryDate);
          const today = new Date(); today.setHours(0, 0, 0, 0);
          const bal = Math.max(0, Math.ceil((exp - today) / (1000 * 60 * 60 * 24)));
          expiryControlHtml = `
            <small>Exp: <strong>${u.expiryDate}</strong></small> <span class="badge ${bal <= 5 ? 'badge-warn' : 'badge-active'}">${bal}d left</span>
            <div style="margin-top:4px; display:flex; gap:4px; flex-wrap:wrap;">
              <button type="button" class="btn-primary btn-sm" onclick="extendDays('${uid}', 30, '')">+30d</button>
              <button type="button" class="btn-outline btn-sm" onclick="adjustExpiryByDays('${uid}', 1)">+1d</button>
              <button type="button" class="btn-outline btn-sm" onclick="adjustExpiryByDays('${uid}', -1)">-1d</button>
              <button type="button" class="btn-warn btn-sm" onclick="extendDays('${uid}', 2, '🎁 +2d Referral Bonus')">+2d Ref</button>
            </div>
          `;
        }

        const partInfoHtml = `
          <div style="margin-top:5px; padding-top:5px; border-top:1px dashed var(--border); font-size:0.76rem;">
            <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; color:#fcd34d;">
              <input type="checkbox" ${partOn ? "checked" : ""} onchange="toggleUserPartPayment('${uid}', this.checked)" style="width:auto; min-height:auto;" />
              Part Pay ${partOn ? "ON" : "OFF"}
            </label>
            <div>Paid: <strong>${sym}${partialPaid}</strong> / ${sym}${finalTotal}</div>
            ${u.nextPartPaymentDate ? `<div>Next: <strong>${escapeHtml(u.nextPartPaymentDate)}</strong></div>` : ""}
            ${u.fullPaymentDate ? `<div>Full: <strong>${escapeHtml(u.fullPaymentDate)}</strong></div>` : ""}
            <button type="button" class="btn-warn btn-sm" style="margin-top:3px; padding:2px 7px; font-size:0.72rem;" onclick="openAdminPartPayModal('${uid}')">Edit Part Pay &amp; Dates</button>
          </div>
        `;

        const rawPhone = String(u.phone || "").trim();
        const digits = rawPhone.replace(/\D/g, "");
        const reminderText = `Hi ${u.name}, update from Lattice Cloud PC (${qty} PC(s), ${sym}${finalTotal})${u.expiryDate ? ` — Expiry: ${u.expiryDate}` : ""}.`;
        let contactBtn = "";
        if (digits.startsWith("1") && digits.length === 11) {
          contactBtn = `<a href="sms:+${digits}?body=${encodeURIComponent(reminderText)}" class="btn btn-primary btn-sm">🇺🇸 SMS</a>`;
        } else if (digits.length >= 10) {
          const waNum = digits.length === 10 ? "91" + digits : digits;
          contactBtn = `<a href="https://wa.me/${waNum}?text=${encodeURIComponent(reminderText)}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp btn-sm">🇮🇳 WA</a>`;
        }

        tbody.innerHTML += `
          <tr class="${u.sosReboot ? 'sos-row' : ''}">
            <td>
              <strong>${escapeHtml(u.name)}</strong><br>
              <small style="color:var(--muted);">${escapeHtml(u.email)}<br>${escapeHtml(u.phone || "")}</small>
              ${u.adminNote ? `<div style="margin-top:3px; font-size:0.75rem; color:#93c5fd;">Note: ${escapeHtml(u.adminNote)}</div>` : ""}
              ${u.referredBy ? `<br><span class="badge badge-warn">Ref by: ${escapeHtml(u.referredBy)}</span>` : ""}
            </td>
            <td>
              ${statusHtml}${trialBadge}${sosBadge}
              <div style="margin-top:5px; display:flex; gap:4px; flex-wrap:wrap;">
                <button type="button" class="btn-outline btn-sm" onclick="viewClientDetails('${uid}')">Info / Proof</button>
                <button type="button" class="btn-success btn-sm" onclick="openAdminReceiptsModal('${uid}')">Receipts (${rcptCount})</button>
              </div>
            </td>
            <td>
              <strong>${qty} PC(s)</strong> × ${sym}${rate} ${disc > 0 ? `<span class="badge badge-active">${disc}% Off</span>` : ""}<br>
              <strong>Total: ${sym}${finalTotal}</strong><br>
              ${expiryControlHtml}
              ${partInfoHtml}
            </td>
            <td>
              <small><strong>${escapeHtml(s.cpu || "-")}</strong> | ${escapeHtml(s.ram || "-")}<br>
              ${escapeHtml(s.gpu || "-")} | HS IP: ${escapeHtml(hs.ip || "-")}<br>
              Port: <strong style="color:#fcd34d;">${escapeHtml(hs.port || "XXXX")}</strong></small>
            </td>
            <td>
              <div style="display:flex; gap:4px; flex-wrap:wrap;">
                <button type="button" class="btn-outline btn-sm" onclick="pickUserForTimer('${uid}')">⏱️ Timer</button>
                <button type="button" class="btn-outline btn-sm" onclick="openEditModal('${uid}')">Edit</button>
                <button type="button" class="btn-outline btn-sm" onclick="openAdminHistoryModal('${uid}')">History</button>
                ${contactBtn}
                <button type="button" class="btn-danger btn-sm" onclick="deleteClientRecord('${uid}')">Del</button>
              </div>
            </td>
          </tr>`;
      });

      if (prevSelectedUid) timerSelect.value = prevSelectedUid;
      if (userCount === 0) {
        timersTbody.innerHTML = `<tr><td colspan="5" style="color:var(--muted);">No client accounts found yet.</td></tr>`;
      }
      document.getElementById("admin-alert-counter").textContent = `${reqCount} Pending/Req | ${trialCount} Trials | ${sosCount} SOS`;
    });

    const q = query(collection(db, "messages"), orderBy("createdAt", "desc"));
    const unsubMsgs = onSnapshot(q, (snap) => {
      const list = document.getElementById("admin-msg-list");
      list.innerHTML = "";
      snap.forEach((docSnap) => {
        const m = docSnap.data();
        const id = docSnap.id;
        list.innerHTML += `
          <div class="msg-item">
            <div><strong>${escapeHtml(m.userName)}:</strong> ${escapeHtml(m.text)}</div>
            ${m.reply ? `<div class="msg-reply"><strong>Your Reply:</strong> ${escapeHtml(m.reply)}</div>` : ""}
            <div style="display:flex; gap:8px; margin-top:8px;">
              <input type="text" id="reply-inp-${id}" placeholder="Write reply to ${escapeHtml(m.userName)}..." value="${escapeHtml(m.reply || '')}" />
              <button type="button" class="btn-primary btn-sm" onclick="sendAdminReply('${id}')">Reply</button>
            </div>
          </div>`;
      });
    });

    registerListener(unsubUsers);
    registerListener(unsubMsgs);
  }

  window.saveOfferItem = async () => {
    const idx = Number(document.getElementById("edit-offer-idx").value);
    const title = sanitizeTextInput(document.getElementById("offer-title-inp").value, 80);
    const description = sanitizeTextInput(document.getElementById("offer-desc-inp").value, 220);
    if (!title || !description) {
      notifyStatus("Please enter both Offer Title and Description.");
      return;
    }
    const item = {
      tag: sanitizeTextInput(document.getElementById("offer-tag-inp").value, 40) || "Special Offer",
      title,
      description,
      code: sanitizeTextInput(document.getElementById("offer-code-inp").value, 24).toUpperCase(),
      active: document.getElementById("offer-active-inp").value === "true"
    };
    const updated = [...getActiveOffers()];
    if (idx >= 0 && updated[idx]) updated[idx] = item;
    else updated.push(item);

    setActiveOffers(updated);
    await setDoc(doc(db, "settings", "global"), { offersList: updated }, { merge: true });
    window.resetOfferForm();
    renderAdminOffersAndPromosLists();
    onOffersOrPromosUpdated();
    notifyStatus("Offer saved and synced to users!");
  };

  window.editOfferItem = (idx) => {
    const o = getActiveOffers()[idx];
    if (!o) return;
    document.getElementById("edit-offer-idx").value = idx;
    document.getElementById("offer-tag-inp").value = o.tag || "";
    document.getElementById("offer-title-inp").value = o.title || "";
    document.getElementById("offer-code-inp").value = o.code || "";
    document.getElementById("offer-active-inp").value = String(o.active !== false);
    document.getElementById("offer-desc-inp").value = o.description || "";
  };

  window.deleteOfferItem = async (idx) => {
    const updated = getActiveOffers().filter((_, i) => i !== idx);
    setActiveOffers(updated);
    await setDoc(doc(db, "settings", "global"), { offersList: updated }, { merge: true });
    renderAdminOffersAndPromosLists();
    onOffersOrPromosUpdated();
    notifyStatus("Offer removed.");
  };

  window.resetOfferForm = () => {
    document.getElementById("edit-offer-idx").value = "-1";
    document.getElementById("offer-tag-inp").value = "";
    document.getElementById("offer-title-inp").value = "";
    document.getElementById("offer-code-inp").value = "";
    document.getElementById("offer-desc-inp").value = "";
    document.getElementById("offer-active-inp").value = "true";
  };

  window.savePromoItem = async () => {
    const idx = Number(document.getElementById("edit-promo-idx").value);
    const code = sanitizeTextInput(document.getElementById("promo-code-inp").value, 24).toUpperCase();
    const value = Math.max(0, Number(document.getElementById("promo-val-inp").value || 0));
    if (!code) {
      notifyStatus("Please enter a Promocode.");
      return;
    }
    const item = {
      code,
      type: document.getElementById("promo-type-inp").value,
      value,
      active: document.getElementById("promo-active-inp").value === "true",
      note: sanitizeTextInput(document.getElementById("promo-note-inp").value, 140)
    };
    const updated = [...getActivePromos()];
    if (idx >= 0 && updated[idx]) updated[idx] = item;
    else updated.push(item);

    setActivePromos(updated);
    await setDoc(doc(db, "settings", "global"), { promocodesList: updated }, { merge: true });
    window.resetPromoForm();
    renderAdminOffersAndPromosLists();
    onOffersOrPromosUpdated();
    notifyStatus(`Promocode ${code} saved!`);
  };

  window.editPromoItem = (idx) => {
    const p = getActivePromos()[idx];
    if (!p) return;
    document.getElementById("edit-promo-idx").value = idx;
    document.getElementById("promo-code-inp").value = p.code || "";
    document.getElementById("promo-type-inp").value = p.type || "percent";
    document.getElementById("promo-val-inp").value = p.value || 0;
    document.getElementById("promo-active-inp").value = String(p.active !== false);
    document.getElementById("promo-note-inp").value = p.note || "";
  };

  window.deletePromoItem = async (idx) => {
    const updated = getActivePromos().filter((_, i) => i !== idx);
    setActivePromos(updated);
    await setDoc(doc(db, "settings", "global"), { promocodesList: updated }, { merge: true });
    renderAdminOffersAndPromosLists();
    onOffersOrPromosUpdated();
    notifyStatus("Promocode removed.");
  };

  window.resetPromoForm = () => {
    document.getElementById("edit-promo-idx").value = "-1";
    document.getElementById("promo-code-inp").value = "";
    document.getElementById("promo-type-inp").value = "percent";
    document.getElementById("promo-val-inp").value = "10";
    document.getElementById("promo-active-inp").value = "true";
    document.getElementById("promo-note-inp").value = "";
  };

  window.toggleShowTimerToAll = async (checked) => {
    await setDoc(doc(db, "settings", "global"), { showTimerToAll: checked }, { merge: true });
  };

  window.saveDefaultTimerHours = async () => {
    const val = Math.max(1, Number(document.getElementById("admin-default-hours-inp").value || 102));
    setDefaultTimerHours(val);
    await setDoc(doc(db, "settings", "global"), { defaultTimerHours: val }, { merge: true });
    notifyStatus(`Default timer constant saved as ${val} hours!`);
  };

  window.loadUserTimerFieldsToForm = (uid) => {
    const u = cachedClients[uid];
    if (!u) return;
    const t = u.hourlyTimer || {};
    const hs = u.headscale || {};
    document.getElementById("timer-machine-name").value = t.machineName || hs.ip || u.name;
    document.getElementById("timer-custom-hours-inp").value = t.hours || getDefaultTimerHours();
    document.getElementById("timer-user-visibility").value = t.visibility || "show";
    document.getElementById("timer-custom-msg").value = t.customMessage || "";
  };

  window.pickUserForTimer = (uid) => {
    document.getElementById("timer-target-uid").value = uid;
    window.loadUserTimerFieldsToForm(uid);
    document.getElementById("timer-custom-hours-inp").focus();
    notifyStatus(`Selected ${cachedClients[uid]?.name || uid} for timer update.`);
  };

  window.updateSelectedUserTimer = async () => {
    const uid = document.getElementById("timer-target-uid").value;
    if (!uid || !cachedClients[uid]) {
      notifyStatus("Please select a user first.");
      return;
    }
    const u = cachedClients[uid];
    const existing = u.hourlyTimer || {};
    const hs = u.headscale || {};
    const hoursVal = Math.max(1, Number(document.getElementById("timer-custom-hours-inp").value || existing.hours || getDefaultTimerHours()));
    const machineName = sanitizeTextInput(document.getElementById("timer-machine-name").value, 60) || existing.machineName || hs.ip || u.name;
    const visibility = document.getElementById("timer-user-visibility").value || "show";
    const customMsg = sanitizeTextInput(document.getElementById("timer-custom-msg").value, 240);

    const now = Date.now();
    const expiresAt = now + hoursVal * 3600 * 1000;

    await updateDoc(doc(db, "users", uid), {
      hourlyTimer: {
        ...existing,
        active: true,
        machineName,
        hours: hoursVal,
        visibility,
        customMessage: customMsg || existing.customMessage || "",
        showMessage: Boolean(customMsg || existing.customMessage),
        startedAt: now,
        expiresAt,
        notifiedMilestones: {}
      }
    });
    notifyStatus(`Updated timer for ${u.name} to ${hoursVal}h!`);
  };

  window.resetSelectedUserTimer = async (overrideUid) => {
    const uid = overrideUid || document.getElementById("timer-target-uid").value;
    if (!uid || !cachedClients[uid]) {
      notifyStatus("Please select a user first.");
      return;
    }
    const u = cachedClients[uid];
    const existing = u.hourlyTimer || {};
    const hs = u.headscale || {};
    const hrs = getDefaultTimerHours();
    const now = Date.now();
    const expiresAt = now + hrs * 3600 * 1000;

    await updateDoc(doc(db, "users", uid), {
      hourlyTimer: {
        ...existing,
        active: true,
        machineName: existing.machineName || hs.ip || u.name,
        hours: hrs,
        visibility: existing.visibility || "show",
        startedAt: now,
        expiresAt,
        notifiedMilestones: {}
      }
    });
    notifyStatus(`Reset ${u.name}'s timer to ${hrs} hours!`);
  };

  window.sendDirectMessageToSelectedUser = async () => {
    const uid = document.getElementById("timer-target-uid").value;
    if (!uid || !cachedClients[uid]) {
      notifyStatus("Please select a user first.");
      return;
    }
    const msgText = sanitizeTextInput(document.getElementById("timer-custom-msg").value, 300);
    if (!msgText) {
      notifyStatus("Enter a message to send to this user.");
      return;
    }
    await sendDirectMessageToUser(uid, msgText);
  };

  window.sendRowMessageToUser = async (uid) => {
    const inp = document.getElementById(`row-user-msg-${uid}`);
    if (!inp) return;
    const msgText = sanitizeTextInput(inp.value, 300);
    if (!msgText) {
      notifyStatus("Type a message first before clicking Send Msg.");
      return;
    }
    await sendDirectMessageToUser(uid, msgText);
  };

  async function sendDirectMessageToUser(uid, msgText) {
    const u = cachedClients[uid];
    if (!u) return;
    const existing = u.hourlyTimer || {};
    const nextVis = existing.visibility === "hide" ? "show" : (existing.visibility || "show");
    await updateDoc(doc(db, "users", uid), {
      "hourlyTimer.customMessage": msgText,
      "hourlyTimer.showMessage": true,
      "hourlyTimer.messageUpdatedAt": Date.now(),
      "hourlyTimer.visibility": nextVis
    });
    cachedClients[uid].hourlyTimer = {
      ...existing,
      customMessage: msgText,
      showMessage: true,
      visibility: nextVis
    };
    const rowInp = document.getElementById(`row-user-msg-${uid}`);
    if (rowInp) rowInp.value = msgText;
    await setDoc(doc(collection(db, "messages")), {
      uid,
      userName: sanitizeTextInput(u.name, 80),
      text: "[Admin Direct Notice]",
      reply: msgText,
      createdAt: serverTimestamp()
    });
    notifyStatus(`Message sent to ${u.name}!`);
  }

  window.stopUserTimer = async (overrideUid) => {
    const uid = overrideUid || document.getElementById("timer-target-uid").value;
    if (!uid || !cachedClients[uid]) return;
    await updateDoc(doc(db, "users", uid), { "hourlyTimer.active": false });
    notifyStatus(`Stopped timer for ${cachedClients[uid].name}.`);
  };

  window.toggleUserPartPayment = async (uid, checked) => {
    await updateDoc(doc(db, "users", uid), { partPaymentEnabled: !!checked });
    notifyStatus(`Part Payment option ${checked ? "ENABLED" : "DISABLED"} for ${cachedClients[uid]?.name || uid}.`);
  };

  window.openAdminPartPayModal = (uid) => {
    const u = cachedClients[uid];
    if (!u) return;
    document.getElementById("adm-pp-uid").value = uid;
    document.getElementById("adm-pp-title").textContent = `💰 Partial Payment & Dates — ${u.name}`;
    document.getElementById("adm-pp-allow-toggle").checked = !!u.partPaymentEnabled;
    document.getElementById("adm-pp-paid").value = Number(u.partialPaidAmount || 0);
    document.getElementById("adm-pp-next-date").value = u.nextPartPaymentDate || "";
    document.getElementById("adm-pp-full-date").value = u.fullPaymentDate || "";
    draftInstallmentRows = Array.isArray(u.installmentSchedule)
      ? u.installmentSchedule.map((r) => ({ ...r }))
      : [];
    renderAdminPartPayRows();
    window.refreshAdminPartPayPreview();
    document.getElementById("admin-partpay-modal").classList.remove("hidden");
  };

  window.closeAdminPartPayModal = () => document.getElementById("admin-partpay-modal").classList.add("hidden");

  window.refreshAdminPartPayPreview = () => {
    const uid = document.getElementById("adm-pp-uid").value;
    const u = cachedClients[uid];
    if (!u) return;
    const sym = u.currency === "USD" ? "$" : "₹";
    const { finalTotal } = calcTotals(u, true);
    const paid = Number(document.getElementById("adm-pp-paid").value || 0);
    const bal = Math.max(0, finalTotal - paid);
    const reqInfo = u.partPaymentRequest
      ? `<div style="margin-top:6px; color:#fcd34d;">📩 User Requested: <strong>${sym}${u.partPaymentRequest.amount}</strong> • Next Date: <strong>${escapeHtml(u.partPaymentRequest.nextDate || "--")}</strong> ${u.partPaymentRequest.note ? "(" + escapeHtml(u.partPaymentRequest.note) + ")" : ""}</div>`
      : "";
    document.getElementById("adm-pp-live-summary").innerHTML = `
      Total Billable: <strong>${sym}${finalTotal}</strong> • Partial Paid: <strong style="color:var(--success);">${sym}${paid}</strong> • Remaining Balance: <strong style="color:var(--warning);">${sym}${bal}</strong>
      ${reqInfo}
    `;
  };

  window.addInstallmentRow = () => {
    draftInstallmentRows.push({
      date: new Date().toISOString().split("T")[0],
      label: `Part #${draftInstallmentRows.length + 1}`,
      amount: 0,
      status: "Scheduled"
    });
    renderAdminPartPayRows();
  };

  window.removeInstallmentRow = (idx) => {
    draftInstallmentRows.splice(idx, 1);
    renderAdminPartPayRows();
  };

  function renderAdminPartPayRows() {
    const tbody = document.getElementById("adm-pp-rows-tbody");
    if (!tbody) return;
    if (draftInstallmentRows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="color:var(--muted);">No extra installment date rows. Click "+ Add Date Row" to add dates &amp; amounts.</td></tr>`;
      return;
    }
    tbody.innerHTML = draftInstallmentRows.map((row, idx) => `
      <tr>
        <td><input type="date" value="${escapeHtml(row.date || "")}" onchange="window.__updateInstallmentField(${idx}, 'date', this.value)" style="padding:5px;" /></td>
        <td><input type="text" value="${escapeHtml(row.label || "")}" onchange="window.__updateInstallmentField(${idx}, 'label', this.value)" style="padding:5px;" /></td>
        <td><input type="number" value="${Number(row.amount || 0)}" onchange="window.__updateInstallmentField(${idx}, 'amount', Number(this.value || 0))" style="padding:5px; width:90px;" /></td>
        <td><input type="text" value="${escapeHtml(row.status || "")}" onchange="window.__updateInstallmentField(${idx}, 'status', this.value)" style="padding:5px;" /></td>
        <td><button type="button" class="btn-danger btn-sm" onclick="removeInstallmentRow(${idx})">Del</button></td>
      </tr>`).join("");
  }

  window.__updateInstallmentField = (idx, key, val) => {
    if (draftInstallmentRows[idx]) draftInstallmentRows[idx][key] = val;
  };

  window.saveAdminPartPayData = async () => {
    const uid = document.getElementById("adm-pp-uid").value;
    if (!uid || !cachedClients[uid]) return;
    const partPaymentEnabled = document.getElementById("adm-pp-allow-toggle").checked;
    const partialPaidAmount = Math.max(0, Number(document.getElementById("adm-pp-paid").value || 0));
    const nextPartPaymentDate = document.getElementById("adm-pp-next-date").value;
    const fullPaymentDate = document.getElementById("adm-pp-full-date").value;

    await updateDoc(doc(db, "users", uid), {
      partPaymentEnabled,
      partialPaidAmount,
      nextPartPaymentDate,
      fullPaymentDate,
      installmentSchedule: draftInstallmentRows
    });
    window.closeAdminPartPayModal();
    notifyStatus("Partial payment & dates saved!");
  };

  window.openAdminReceiptsModal = (uid) => {
    const u = cachedClients[uid];
    if (!u) return;
    document.getElementById("adm-rcpt-uid").value = uid;
    document.getElementById("adm-rcpt-title").textContent = `🧾 Payment Receipts — ${u.name}`;
    document.getElementById("adm-rcpt-date").value = new Date().toISOString().split("T")[0];
    document.getElementById("adm-rcpt-amt").value = calcTotals(u, true).finalTotal;
    document.getElementById("adm-rcpt-note").value = "";
    document.getElementById("adm-rcpt-file").value = "";
    renderAdminReceiptsTable(uid);
    document.getElementById("admin-receipts-modal").classList.remove("hidden");
  };

  window.closeAdminReceiptsModal = () => document.getElementById("admin-receipts-modal").classList.add("hidden");

  function renderAdminReceiptsTable(uid) {
    const u = cachedClients[uid];
    if (!u) return;
    const sym = u.currency === "USD" ? "$" : "₹";
    const rcpts = Array.isArray(u.paymentReceipts) ? u.paymentReceipts : [];
    const tbody = document.getElementById("adm-rcpt-tbody");
    if (rcpts.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="color:var(--muted);">No receipts uploaded yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = rcpts.map((r, idx) => `
      <tr>
        <td>${escapeHtml(r.date || "--")}</td>
        <td><small>${escapeHtml(r.uploadedBy || "User")}</small></td>
        <td><strong>${sym}${r.amount || 0}</strong><br><small style="color:var(--muted);">${escapeHtml(r.note || "")}</small></td>
        <td>${r.fileData ? renderDownloadLink(r.fileData, r.fileName || `Receipt_${idx + 1}`, "⬇️ File") : `<small style="color:var(--muted);">Note only</small>`}</td>
        <td>
          <button type="button" class="btn-outline btn-sm" onclick="editAdminReceipt('${uid}', ${idx})">Edit</button>
          <button type="button" class="btn-danger btn-sm" onclick="deleteAdminReceipt('${uid}', ${idx})">Del</button>
        </td>
      </tr>`).join("");
  }

  window.adminUploadReceiptForClient = async () => {
    const uid = document.getElementById("adm-rcpt-uid").value;
    const u = cachedClients[uid];
    if (!u) return;
    const file = document.getElementById("adm-rcpt-file").files[0];
    const date = document.getElementById("adm-rcpt-date").value || new Date().toISOString().split("T")[0];
    const amount = Number(document.getElementById("adm-rcpt-amt").value || 0);
    const note = sanitizeTextInput(document.getElementById("adm-rcpt-note").value, 160) || "Admin Uploaded Receipt";

    try {
      const compressed = await compressImageOrFileToDataUrl(file);
      const entry = {
        id: "rcpt_" + Date.now(),
        date,
        uploadedBy: "Admin",
        amount,
        note,
        fileName: compressed.fileName,
        fileData: compressed.dataUrl
      };
      const updated = [...(Array.isArray(u.paymentReceipts) ? u.paymentReceipts : []), entry];
      await updateDoc(doc(db, "users", uid), { paymentReceipts: updated });
      cachedClients[uid].paymentReceipts = updated;
      renderAdminReceiptsTable(uid);
      notifyStatus(compressed.wasCompressed ? "Image compressed & receipt saved!" : "Receipt saved!");
    } catch (err) {
      notifyStatus("Error: " + err.message);
    }
  };

  window.editAdminReceipt = async (uid, idx) => {
    const u = cachedClients[uid];
    const rcpts = Array.isArray(u?.paymentReceipts) ? u.paymentReceipts : [];
    if (!u || !rcpts[idx]) return;
    const cur = rcpts[idx];
    const newAmt = prompt("Update receipt amount:", cur.amount || 0);
    if (newAmt === null) return;
    const newNote = prompt("Update receipt note/ref:", cur.note || "");
    const updated = [...rcpts];
    updated[idx] = {
      ...cur,
      amount: Number(newAmt || 0),
      note: newNote !== null ? sanitizeTextInput(newNote, 160) : cur.note
    };
    await updateDoc(doc(db, "users", uid), { paymentReceipts: updated });
    cachedClients[uid].paymentReceipts = updated;
    renderAdminReceiptsTable(uid);
    notifyStatus("Receipt updated!");
  };

  window.deleteAdminReceipt = async (uid, idx) => {
    const u = cachedClients[uid];
    const rcpts = Array.isArray(u?.paymentReceipts) ? u.paymentReceipts : [];
    if (!u || !confirm("Delete this payment receipt?")) return;
    const updated = rcpts.filter((_, i) => i !== idx);
    await updateDoc(doc(db, "users", uid), { paymentReceipts: updated });
    cachedClients[uid].paymentReceipts = updated;
    renderAdminReceiptsTable(uid);
    notifyStatus("Receipt deleted!");
  };

  window.approvePaymentAndStart30 = async (uid) => {
    const u = cachedClients[uid];
    if (!u) return;
    const { qty, finalTotal } = calcTotals(u, true);
    const today = new Date();
    const exp = new Date();
    exp.setDate(today.getDate() + 30);
    const startStr = today.toISOString().split("T")[0];
    const expStr = exp.toISOString().split("T")[0];

    await updateDoc(doc(db, "users", uid), {
      serviceStatus: "active",
      startDate: startStr,
      expiryDate: expStr,
      totalDays: 30,
      history: arrayUnion({
        date: startStr,
        label: "✅ Initial 30d Activation",
        pcCount: qty,
        amount: finalTotal,
        days: 30,
        newExpiry: expStr
      })
    });
    notifyStatus(`Approved & started 30-day plan for ${u.name}!`);
  };

  window.adjustExpiryByDays = async (uid, deltaDays) => {
    const u = cachedClients[uid];
    if (!u || !u.expiryDate) return;
    const base = new Date(u.expiryDate);
    base.setDate(base.getDate() + deltaDays);
    const newExpiry = base.toISOString().split("T")[0];
    await updateDoc(doc(db, "users", uid), {
      expiryDate: newExpiry,
      totalDays: Math.max(1, (u.totalDays || 30) + deltaDays)
    });
    notifyStatus(`Adjusted expiry by ${deltaDays > 0 ? "+" + deltaDays : deltaDays}d to ${newExpiry}.`);
  };

  window.markTrialDone = async (uid) => {
    await updateDoc(doc(db, "users", uid), { trialStatus: "completed" });
    notifyStatus("Trial marked completed.");
  };

  window.clearSos = async (uid) => {
    await updateDoc(doc(db, "users", uid), { sosReboot: false });
    notifyStatus("Reboot SOS cleared.");
  };

  window.saveBroadcast = async () => {
    const text = sanitizeTextInput(document.getElementById("admin-broadcast-input").value, 300);
    await setDoc(doc(db, "settings", "global"), { broadcast: text, broadcastId: Date.now() }, { merge: true });
    notifyStatus("Highlighted notice posted live to clients!");
  };

  window.clearBroadcast = async () => {
    document.getElementById("admin-broadcast-input").value = "";
    await setDoc(doc(db, "settings", "global"), { broadcast: "", broadcastId: 0 }, { merge: true });
    notifyStatus("Notice cleared.");
  };

  window.toggleKycSetting = async (checked) => {
    await setDoc(doc(db, "settings", "global"), { kycRequired: checked }, { merge: true });
  };

  window.toggleSysSetting = async (checked) => {
    await setDoc(doc(db, "settings", "global"), { sysOnline: checked }, { merge: true });
  };

  window.viewClientDetails = (uid) => {
    const u = cachedClients[uid];
    if (!u) return;
    const proofHtml = u.proofBase64
      ? `<div style="margin-top:10px;"><strong>Digital Proof:</strong><br>${renderDownloadLink(u.proofBase64, u.proofFileName || `Proof_${u.name}.jpg`, "⬇️ Download Submitted Proof")}</div>`
      : `<div style="margin-top:8px; color:var(--muted);">No digital proof uploaded.</div>`;

    document.getElementById("view-client-body").innerHTML = `
      <div class="spec-row"><span class="spec-key">User ID</span><strong style="font-family:monospace;">${escapeHtml(uid)}</strong></div>
      <div class="spec-row"><span class="spec-key">Full Name</span><strong>${escapeHtml(u.name)}</strong></div>
      <div class="spec-row"><span class="spec-key">Email</span><strong>${escapeHtml(u.email)}</strong></div>
      <div class="spec-row"><span class="spec-key">Phone</span><strong>${escapeHtml(u.phone || "--")}</strong></div>
      <div class="spec-row"><span class="spec-key">Current Address</span><strong>${escapeHtml(u.address || "--")}</strong></div>
      <div class="spec-row"><span class="spec-key">Selected Plan</span><strong>${escapeHtml(u.selectedPlan || "Team Cloud PC")}</strong></div>
      <div class="spec-row"><span class="spec-key">PC Count &amp; Discount</span><strong>${Math.max(MIN_USER_PC_QTY, Number(u.pcCount || MIN_USER_PC_QTY))} PC(s) | ${u.discountPercent || 0}% Off</strong></div>
      <div class="spec-row"><span class="spec-key">Referred By</span><strong>${escapeHtml(u.referredBy || "Direct")}</strong></div>
      <div class="spec-row"><span class="spec-key">ID / Reference</span><strong>${escapeHtml(u.idReference || "Not Provided")}</strong></div>
      <div class="spec-row"><span class="spec-key">Service Status</span><strong>${escapeHtml(u.serviceStatus || "awaiting_payment")}</strong></div>
      ${proofHtml}
    `;
    document.getElementById("view-client-modal").classList.remove("hidden");
  };

  window.extendDays = async (uid, daysToAdd, customLabel) => {
    const u = cachedClients[uid];
    if (!u) return;
    const { qty, finalTotal } = calcTotals(u, true);
    const base = (u.expiryDate && new Date(u.expiryDate) > new Date()) ? new Date(u.expiryDate) : new Date();
    base.setDate(base.getDate() + daysToAdd);
    const newExpiry = base.toISOString().split("T")[0];
    const todayStr = new Date().toISOString().split("T")[0];

    await updateDoc(doc(db, "users", uid), {
      serviceStatus: "active",
      startDate: u.startDate || todayStr,
      expiryDate: newExpiry,
      totalDays: daysToAdd === 30 ? 30 : (u.totalDays || 30) + daysToAdd,
      history: arrayUnion({
        date: todayStr,
        label: customLabel || `${daysToAdd}d Renewal`,
        pcCount: qty,
        amount: customLabel ? 0 : finalTotal,
        days: daysToAdd,
        newExpiry
      })
    });
    notifyStatus(`Extended ${u.name}'s plan by ${daysToAdd} days!`);
  };

  window.openAdminHistoryModal = (uid) => {
    const u = cachedClients[uid];
    if (!u) return;
    document.getElementById("hist-modal-uid").value = uid;
    document.getElementById("hist-modal-title").textContent = `🧾 History for ${u.name}`;
    const todayStr = new Date().toISOString().split("T")[0];
    document.getElementById("new-hist-date").value = todayStr;
    document.getElementById("new-hist-exp").value = u.expiryDate || todayStr;
    document.getElementById("new-hist-pcs").value = Math.max(MIN_USER_PC_QTY, Number(u.pcCount || MIN_USER_PC_QTY));
    document.getElementById("new-hist-amt").value = calcTotals(u, true).finalTotal;
    renderAdminHistoryRows(uid);
    document.getElementById("admin-history-modal").classList.remove("hidden");
  };

  function renderAdminHistoryRows(uid) {
    const u = cachedClients[uid];
    const sym = u.currency === "USD" ? "$" : "₹";
    const hist = u.history || [];
    const tbody = document.getElementById("admin-hist-tbody");
    if (hist.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="color:var(--muted);">No history entries yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = hist.map((h, idx) => `
      <tr>
        <td>${escapeHtml(h.date)}</td>
        <td>${escapeHtml(h.label || `${h.days}d Plan`)}</td>
        <td>${h.pcCount || MIN_USER_PC_QTY}</td>
        <td>${sym}${h.amount || 0}</td>
        <td>${escapeHtml(h.newExpiry || "--")}</td>
        <td>
          <button type="button" class="btn-outline btn-sm" onclick="editHistoryAmount('${uid}', ${idx})">Edit</button>
          <button type="button" class="btn-danger btn-sm" onclick="deleteHistoryEntry('${uid}', ${idx})">Del</button>
        </td>
      </tr>`).join("");
  }

  window.addAdminHistoryEntry = async () => {
    const uid = document.getElementById("hist-modal-uid").value;
    const u = cachedClients[uid];
    if (!u) return;
    const entry = {
      date: document.getElementById("new-hist-date").value,
      label: sanitizeTextInput(document.getElementById("new-hist-label").value, 80) || "30d Renewal",
      pcCount: Math.max(MIN_USER_PC_QTY, Number(document.getElementById("new-hist-pcs").value || MIN_USER_PC_QTY)),
      amount: Number(document.getElementById("new-hist-amt").value || 0),
      days: Number(document.getElementById("new-hist-days").value || 30),
      newExpiry: document.getElementById("new-hist-exp").value
    };
    const updatedHist = [...(u.history || []), entry];
    await updateDoc(doc(db, "users", uid), { history: updatedHist });
    cachedClients[uid].history = updatedHist;
    renderAdminHistoryRows(uid);
    notifyStatus("History record added!");
  };

  window.editHistoryAmount = async (uid, idx) => {
    const u = cachedClients[uid];
    if (!u || !u.history[idx]) return;
    const current = u.history[idx];
    const newAmt = prompt("Enter updated amount paid:", current.amount || 0);
    if (newAmt === null) return;
    const newLabel = prompt("Enter updated label/description:", current.label || "30d Renewal");
    const updatedHist = [...u.history];
    updatedHist[idx] = {
      ...current,
      amount: Number(newAmt),
      label: newLabel ? sanitizeTextInput(newLabel, 80) : current.label
    };
    await updateDoc(doc(db, "users", uid), { history: updatedHist });
    cachedClients[uid].history = updatedHist;
    renderAdminHistoryRows(uid);
  };

  window.deleteHistoryEntry = async (uid, idx) => {
    const u = cachedClients[uid];
    if (!u || !confirm("Delete this history entry?")) return;
    const updatedHist = u.history.filter((_, i) => i !== idx);
    await updateDoc(doc(db, "users", uid), { history: updatedHist });
    cachedClients[uid].history = updatedHist;
    renderAdminHistoryRows(uid);
  };

  window.deleteClientRecord = async (uid) => {
    const u = cachedClients[uid];
    if (!confirm(`Permanently delete ALL data for ${u ? u.name : "this client"}? This cannot be undone.`)) return;
    await deleteDoc(doc(db, "users", uid));
    notifyStatus("Client record deleted.");
  };

  window.sendAdminReply = async (msgId) => {
    const reply = sanitizeTextInput(document.getElementById(`reply-inp-${msgId}`).value, 500);
    await updateDoc(doc(db, "messages", msgId), { reply });
    notifyStatus("Reply sent!");
  };

  window.openAddClientModal = () => {
    document.getElementById("edit-modal-heading").textContent = "➕ Add New Cloud PC Client (Min. 5 PCs)";
    document.getElementById("edit-uid").value = "manual_" + Date.now();
    document.getElementById("edit-is-new").value = "1";
    document.getElementById("edit-name").value = "";
    document.getElementById("edit-email").value = "";
    document.getElementById("edit-phone").value = "";
    document.getElementById("edit-account-pass").value = "";
    document.getElementById("edit-address").value = "";
    document.getElementById("edit-service-status").value = "awaiting_payment";
    document.getElementById("edit-currency").value = "INR";
    document.getElementById("edit-rent").value = 3500;
    document.getElementById("edit-pccount").value = MIN_USER_PC_QTY;
    document.getElementById("edit-discount").value = 0;
    document.getElementById("edit-days").value = 30;
    document.getElementById("edit-start").value = "";
    document.getElementById("edit-expiry").value = "";
    document.getElementById("edit-cpu").value = "";
    document.getElementById("edit-ram").value = "";
    document.getElementById("edit-gpu").value = "";
    document.getElementById("edit-storage").value = "";
    document.getElementById("edit-notes").value = "";
    document.getElementById("edit-hs-ip").value = "";
    document.getElementById("edit-hs-port").value = "";
    document.getElementById("edit-hs-user").value = "";
    document.getElementById("edit-hs-pass").value = "";
    document.getElementById("edit-client-modal").classList.remove("hidden");
  };

  window.openEditModal = (uid) => {
    const u = cachedClients[uid];
    if (!u) return;
    document.getElementById("edit-modal-heading").textContent = "✏️ Edit Client Plan, Expiry & Headscale";
    document.getElementById("edit-uid").value = uid;
    document.getElementById("edit-is-new").value = "0";
    document.getElementById("edit-name").value = u.name || "";
    document.getElementById("edit-email").value = u.email || "";
    document.getElementById("edit-phone").value = u.phone || "";
    document.getElementById("edit-account-pass").value = u.adminNote || "";
    document.getElementById("edit-address").value = u.address || "";
    document.getElementById("edit-service-status").value = u.serviceStatus || (u.expiryDate ? "active" : "awaiting_payment");
    document.getElementById("edit-currency").value = u.currency || "INR";
    document.getElementById("edit-rent").value = u.rentAmount || 0;
    document.getElementById("edit-pccount").value = Math.max(MIN_USER_PC_QTY, Number(u.pcCount || MIN_USER_PC_QTY));
    document.getElementById("edit-discount").value = u.discountPercent || 0;
    document.getElementById("edit-days").value = u.totalDays || 30;
    document.getElementById("edit-start").value = u.startDate || "";
    document.getElementById("edit-expiry").value = u.expiryDate || "";
    const s = u.specs || {};
    document.getElementById("edit-cpu").value = s.cpu || "";
    document.getElementById("edit-ram").value = s.ram || "";
    document.getElementById("edit-gpu").value = s.gpu || "";
    document.getElementById("edit-storage").value = s.storage || "";
    document.getElementById("edit-notes").value = s.notes || "";
    const hs = u.headscale || {};
    document.getElementById("edit-hs-ip").value = hs.ip || "";
    document.getElementById("edit-hs-port").value = hs.port || "";
    document.getElementById("edit-hs-user").value = hs.user || "";
    document.getElementById("edit-hs-pass").value = hs.pass || "";
    document.getElementById("edit-client-modal").classList.remove("hidden");
  };

  window.closeEditModal = () => document.getElementById("edit-client-modal").classList.add("hidden");

  window.saveClientEdits = async () => {
    const uid = document.getElementById("edit-uid").value;
    const isNew = document.getElementById("edit-is-new").value === "1";
    const statusVal = document.getElementById("edit-service-status").value;
    let startVal = document.getElementById("edit-start").value;
    let expiryVal = document.getElementById("edit-expiry").value;

    if (statusVal === "active" && !expiryVal) {
      const today = new Date();
      const exp = new Date();
      exp.setDate(today.getDate() + 30);
      startVal = today.toISOString().split("T")[0];
      expiryVal = exp.toISOString().split("T")[0];
    }

    const payload = {
      name: sanitizeTextInput(document.getElementById("edit-name").value, 80),
      email: sanitizeTextInput(document.getElementById("edit-email").value, 120).toLowerCase(),
      phone: sanitizeTextInput(document.getElementById("edit-phone").value, 30),
      adminNote: sanitizeTextInput(document.getElementById("edit-account-pass").value, 140),
      address: sanitizeTextInput(document.getElementById("edit-address").value, 240),
      serviceStatus: statusVal,
      currency: document.getElementById("edit-currency").value,
      rentAmount: Number(document.getElementById("edit-rent").value),
      pcCount: Math.max(MIN_USER_PC_QTY, Number(document.getElementById("edit-pccount").value || MIN_USER_PC_QTY)),
      pcQtyUpdated: true,
      discountPercent: Math.min(100, Math.max(0, Number(document.getElementById("edit-discount").value || 0))),
      totalDays: Number(document.getElementById("edit-days").value),
      startDate: startVal,
      expiryDate: expiryVal,
      specs: {
        cpu: sanitizeTextInput(document.getElementById("edit-cpu").value, 80),
        ram: sanitizeTextInput(document.getElementById("edit-ram").value, 60),
        gpu: sanitizeTextInput(document.getElementById("edit-gpu").value, 80),
        storage: sanitizeTextInput(document.getElementById("edit-storage").value, 60),
        notes: sanitizeTextInput(document.getElementById("edit-notes").value, 160)
      },
      headscale: {
        ip: sanitizeTextInput(document.getElementById("edit-hs-ip").value, 64),
        port: sanitizeTextInput(document.getElementById("edit-hs-port").value, 16),
        user: sanitizeTextInput(document.getElementById("edit-hs-user").value, 64),
        pass: sanitizeTextInput(document.getElementById("edit-hs-pass").value, 80)
      }
    };

    if (isNew) {
      payload.history = [];
      payload.sosReboot = false;
      payload.trialStatus = "eligible";
      payload.partPaymentEnabled = false;
      payload.partialPaidAmount = 0;
      payload.installmentSchedule = [];
      payload.paymentReceipts = [];
      await setDoc(doc(db, "users", uid), payload);
    } else {
      await updateDoc(doc(db, "users", uid), payload);
    }
    window.closeEditModal();
    notifyStatus("Client data saved!");
  };

  window.renewFromModal = async () => {
    if (modalRenewTargetUid) {
      await window.resetSelectedUserTimer(modalRenewTargetUid);
      closeModal();
    }
  };

  return {
    resetAdminCache,
    startTickers,
    renderAdminOffersAndPromosLists,
    loadAdminPanel
  };
}