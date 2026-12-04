const STORAGE_KEY = "splitledger_data_v1";

let appState = {
    activeGroupId: null,
    groups: {}
};

// escape HTML characters before rendering user text
function escHtml(s) {
    return String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// matches .av-0 through .av-7 in CSS
const AV_COLORS = 8;

function avatarClass(name) {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return `av-${h % AV_COLORS}`;
}

function initials(name) {
    return name.trim().split(/\s+/).map(w => w[0]).join("").toUpperCase().slice(0, 2);
}

const TRASH_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`;

// clear untouched legacy demo data for returning browsers
function isUntouchedDemoState(state) {
    if (!state || !state.groups) return false;
    const keys = Object.keys(state.groups);
    if (keys.length !== 1 || keys[0] !== "default") return false;
    const g = state.groups.default;
    return (
        g &&
        g.name === "✈️ Goa Trip" &&
        Array.isArray(g.expenses) && g.expenses.length === 0 &&
        Array.isArray(g.settled) && g.settled.length === 0 &&
        Array.isArray(g.members) &&
        g.members.length === 3 &&
        g.members[0] === "Aarav" && g.members[1] === "Riya" && g.members[2] === "Kabir"
    );
}

function loadState() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            if (isUntouchedDemoState(parsed)) {
                appState = { activeGroupId: null, groups: {} };
                saveState();
            } else {
                appState = parsed;
            }
        } catch (e) {
            console.error("Failed to parse localStorage", e);
        }
    } else {
        saveState();
    }

    if (!appState.groups || typeof appState.groups !== "object") {
        appState.groups = {};
    }
    if (!appState.activeGroupId || !appState.groups[appState.activeGroupId]) {
        const ids = Object.keys(appState.groups);
        appState.activeGroupId = ids.length > 0 ? ids[0] : null;
    }
}

function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
}

function getActiveGroup() {
    if (!appState.activeGroupId) return null;
    return appState.groups[appState.activeGroupId] || null;
}

function showToast(message, actionLabel, onAction) {
    const old = document.getElementById("noMemberToast");
    if (old) old.remove();

    const toast = document.createElement("div");
    toast.id = "noMemberToast";
    toast.className = "no-member-toast";

    const msgSpan = document.createElement("span");
    msgSpan.textContent = message;
    toast.appendChild(msgSpan);

    if (actionLabel && typeof onAction === "function") {
        const btn = document.createElement("button");
        btn.className = "toast-btn";
        btn.textContent = actionLabel;
        btn.addEventListener("click", () => {
            toast.remove();
            onAction();
        });
        toast.appendChild(btn);
    }

    document.body.appendChild(toast);
    setTimeout(() => { if (toast.parentNode) toast.remove(); }, 4500);
}

function renderSelectors() {
    const groupSelect = document.getElementById("groupSelect");
    groupSelect.innerHTML = "";
    Object.entries(appState.groups).forEach(([id, grp]) => {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = grp.name;
        if (id === appState.activeGroupId) opt.selected = true;
        groupSelect.appendChild(opt);
    });

    const filterPayer = document.getElementById("filterPayer");
    const expPayer    = document.getElementById("expPayer");
    filterPayer.innerHTML = `<option value="ALL">All payers</option>`;
    expPayer.innerHTML = "";

    const group = getActiveGroup();
    if (!group) return;

    group.members.forEach(m => {
        filterPayer.innerHTML += `<option value="${escHtml(m)}">${escHtml(m)}</option>`;
        expPayer.innerHTML    += `<option value="${escHtml(m)}">${escHtml(m)}</option>`;
    });

    expPayer.innerHTML += `<option value="__add_new__" class="opt-add-new">+ Add new member…</option>`;
}

// fetch settlement balances from Flask and update UI
async function syncWithEngine() {
    const group = getActiveGroup();
    if (!group) return;

    try {
        const res = await fetch("/api/settle", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                members:  group.members,
                expenses: group.expenses,
                settled:  group.settled
            })
        });
        const data = await res.json();

        document.getElementById("totalSpend").textContent  = `₹${data.total_spend.toFixed(2)}`;
        document.getElementById("memberCount").textContent = group.members.length;

        const memberList = document.getElementById("memberList");
        memberList.innerHTML = "";

        const unsettled = group.members.filter(m => Math.abs(data.balances[m] || 0) > 0.01);
        const settled   = group.members.filter(m => Math.abs(data.balances[m] || 0) <= 0.01);

        const renderBadge = (m, isSettled) => {
            const bal   = data.balances[m] || 0;
            const cls   = bal > 0 ? "bal-pos" : (bal < 0 ? "bal-neg" : "bal-zero");
            const sign  = bal > 0 ? "+" : (bal < 0 ? "-" : "");
            const avCls = avatarClass(m);
            const subTxt = bal < -0.01 ? "Needs to settle up" : (bal > 0.01 ? "Gets back" : "All even");

            const badge = document.createElement("div");
            badge.className = "member-badge" + (isSettled ? " member-settled" : "");
            badge.innerHTML = `
                <div class="member-avatar ${avCls}">${escHtml(initials(m))}</div>
                <span class="member-name">${escHtml(m)}</span>
                ${isSettled
                    ? `<span class="badge-settled-tag">Settled</span>`
                    : `<div class="member-bal-wrap"><span class="${cls}">${sign}₹${Math.abs(bal).toFixed(2)}</span><span class="member-bal-sub">${subTxt}</span></div>`
                }
                <button class="btn-delete-member" title="Remove ${escHtml(m)}" aria-label="Remove ${escHtml(m)}">${TRASH_SVG}</button>
            `;
            badge.querySelector(".btn-delete-member").addEventListener("click", () => {
                deleteMember(m);
            });
            memberList.appendChild(badge);
        };

        unsettled.forEach(m => renderBadge(m, false));
        settled.forEach(m   => renderBadge(m, true));

        if (group.members.length === 0) {
            memberList.innerHTML = `<p class="empty-msg">No members yet. Add a member from the menu to get started.</p>`;
        }

        const settlementList = document.getElementById("settlementList");
        if (data.transfers.length === 0) {
            settlementList.innerHTML = `<p class="empty-msg">All settled up.</p>`;
        } else {
            settlementList.innerHTML = "";
            data.transfers.forEach(tx => {
                const div = document.createElement("div");
                div.className = "settlement-item";
                div.innerHTML = `
                    <div class="member-avatar ${avatarClass(tx.from)}" style="width:28px;height:28px;font-size:10px;">${escHtml(initials(tx.from))}</div>
                    <div class="settlement-names">
                        <span class="settlement-line">${escHtml(tx.from)} owes ${escHtml(tx.to)}</span>
                        <div class="settlement-amt">₹${tx.amount.toFixed(2)}</div>
                    </div>
                    <button class="btn-settle">Mark Paid</button>
                `;
                div.querySelector(".btn-settle").addEventListener("click", () => {
                    group.settled.push({
                        from: tx.from, to: tx.to,
                        amount: tx.amount,
                        date: new Date().toISOString().split("T")[0]
                    });
                    saveState();
                    refreshUI().catch(console.error);
                });
                settlementList.appendChild(div);
            });
        }
    } catch (err) {
        console.error("Settlement engine error:", err);
        document.getElementById("settlementList").innerHTML =
            `<p class="empty-msg" style="color:var(--coral);">Could not load settlements. Check server connection.</p>`;
    }
}

function renderExpenses() {
    const group       = getActiveGroup();
    const expenseList = document.getElementById("expenseList");
    if (!group) return;

    const payerFilter = document.getElementById("filterPayer").value;
    const catFilter   = document.getElementById("filterCategory").value;

    const filtered = group.expenses.filter(exp => {
        const okPayer = payerFilter === "ALL" || exp.payer === payerFilter;
        const okCat   = catFilter   === "ALL" || exp.category === catFilter;
        return okPayer && okCat;
    });

    if (filtered.length === 0) {
        expenseList.innerHTML = `<p class="empty-msg">No expenses recorded yet.</p>`;
        return;
    }

    expenseList.innerHTML = "";
    filtered.slice().reverse().forEach(exp => {
        const div = document.createElement("div");
        div.className = "expense-item";
        const avCls = avatarClass(exp.payer);
        const amtNum = parseFloat(exp.amount || 0).toFixed(2);
        div.innerHTML = `
            <div class="exp-avatar ${avCls}" aria-hidden="true">${escHtml(initials(exp.payer))}</div>
            <div class="exp-left">
                <div class="exp-title">${escHtml(exp.title)}</div>
                <div class="exp-meta">
                    <span>Paid by ${escHtml(exp.payer)}</span>
                    <span class="meta-sep">·</span>
                    <span>${escHtml(exp.category)}</span>
                    <span class="meta-sep">·</span>
                    <span>${escHtml(exp.date)}</span>
                </div>
            </div>
            <div class="exp-right">
                <div class="exp-right-stack">
                    <div class="exp-amount">₹${amtNum}</div>
                    <div class="exp-paid-sub">Paid by ${escHtml(exp.payer)}</div>
                </div>
                <button class="btn-del" title="Delete expense" aria-label="Delete ${escHtml(exp.title)}">${TRASH_SVG}</button>
            </div>
        `;
        div.querySelector(".btn-del").addEventListener("click", () => {
            group.expenses = group.expenses.filter(item => item.id !== exp.id);
            saveState();
            refreshUI().catch(console.error);
        });
        expenseList.appendChild(div);
    });
}

function renderSplitInputs() {
    const group     = getActiveGroup();
    const splitType = document.getElementById("splitType").value;
    const container = document.getElementById("splitInputsContainer");
    container.innerHTML = "";

    if (!group || group.members.length === 0) {
        container.innerHTML = `<p class="empty-msg" style="font-size:13px;">Add at least one member first.</p>`;
        return;
    }

    if (splitType === "equal") {
        group.members.forEach(m => {
            const avCls = avatarClass(m);
            container.innerHTML += `
                <div class="split-row">
                    <label class="split-row-name">
                        <input type="checkbox" class="split-check" value="${escHtml(m)}" checked>
                        <span class="split-row-avatar ${avCls}">${escHtml(initials(m))}</span>
                        <span>${escHtml(m)}</span>
                    </label>
                    <span class="split-share-label">Equal</span>
                </div>
            `;
        });
    } else {
        const unit = splitType === "exact" ? "₹" : "%";
        group.members.forEach(m => {
            const avCls = avatarClass(m);
            container.innerHTML += `
                <div class="split-row">
                    <span class="split-row-name">
                        <span class="split-row-avatar ${avCls}">${escHtml(initials(m))}</span>
                        <span>${escHtml(m)}</span>
                    </span>
                    <input type="number" step="0.01" min="0" class="split-val" data-member="${escHtml(m)}" placeholder="0 ${unit}">
                </div>
            `;
        });
    }
}

function syncDashboardVisibility() {
    const hasGroup  = Boolean(getActiveGroup());
    const emptyEl   = document.getElementById("emptyGroupState");
    const dashEl    = document.getElementById("dashboardContent");
    const fabEl     = document.getElementById("fabAddExpense");

    if (emptyEl) emptyEl.classList.toggle("hidden", hasGroup);
    if (dashEl)  dashEl.classList.toggle("hidden", !hasGroup);
    if (fabEl)   fabEl.classList.toggle("hidden-by-state", !hasGroup);
}

async function refreshUI() {
    syncDashboardVisibility();
    renderSelectors();
    renderExpenses();
    await syncWithEngine();
}

let ngMembers = [];

function ngRenderChips() {
    const list = document.getElementById("ngMemberList");
    list.innerHTML = "";
    ngMembers.forEach((m, idx) => {
        const chip = document.createElement("div");
        chip.className = "ng-member-chip";
        chip.innerHTML = `<span>${escHtml(m)}</span><button type="button" class="ng-remove-btn" aria-label="Remove ${escHtml(m)}">×</button>`;
        chip.querySelector(".ng-remove-btn").addEventListener("click", () => {
            ngMembers.splice(idx, 1);
            ngRenderChips();
        });
        list.appendChild(chip);
    });
    document.getElementById("ngMemberCount").textContent = ngMembers.length;
}

function deleteMember(name) {
    const group = getActiveGroup();
    if (!group) return;

    const hasExpenses = group.expenses.some(
        ex => ex.payer === name || (ex.splits && name in ex.splits)
    );
    const confirmMsg = hasExpenses
        ? `Remove "${name}" from this group? Their paid expenses stay, while their split shares and settled records will be removed.`
        : `Remove "${name}" from this group?`;

    if (!confirm(confirmMsg)) return;

    group.members = group.members.filter(m => m !== name);
    group.expenses.forEach(ex => {
        if (ex.splits && name in ex.splits) {
            delete ex.splits[name];
        }
    });
    group.settled = group.settled.filter(tx => tx.from !== name && tx.to !== name);

    saveState();
    refreshUI().catch(console.error);
}

function ngCommitMember() {
    const input = document.getElementById("ngMemberInput");
    const name  = input.value.trim();
    const errEl = document.getElementById("ngMembersError");
    if (!name) return;
    if (ngMembers.map(m => m.toLowerCase()).includes(name.toLowerCase())) {
        errEl.textContent = `"${name}" is already added.`;
        return;
    }
    errEl.textContent = "";
    ngMembers.push(name);
    ngRenderChips();
    input.value = "";
    input.focus();
}

document.addEventListener("DOMContentLoaded", () => {
    loadState();
    refreshUI().catch(console.error);

    document.getElementById("groupSelect").addEventListener("change", e => {
        appState.activeGroupId = e.target.value;
        saveState();
        refreshUI().catch(console.error);
    });

    function openNewGroupModal() {
        if (typeof closeSidebar === "function") closeSidebar();
        ngMembers = [];
        document.getElementById("newGroupForm").reset();
        document.getElementById("ngMemberList").innerHTML = "";
        document.getElementById("ngMemberCount").textContent = "0";
        document.getElementById("ngMembersError").textContent = "";
        document.getElementById("ngAddRow").classList.add("hidden");
        document.getElementById("ngMemberInput").value = "";
        document.querySelectorAll(".emoji-tile").forEach(b => {
            b.classList.remove("active");
            b.setAttribute("aria-pressed", "false");
        });
        const noneTile = document.querySelector(".emoji-tile[data-emoji='']");
        if (noneTile) {
            noneTile.classList.add("active");
            noneTile.setAttribute("aria-pressed", "true");
        }
        document.getElementById("newGroupModal").classList.remove("hidden");
        setTimeout(() => document.getElementById("ngGroupName").focus(), 120);
    }

    document.getElementById("btnNewGroup").addEventListener("click", openNewGroupModal);

    document.getElementById("emojiPicker").addEventListener("click", e => {
        const btn = e.target.closest(".emoji-tile");
        if (!btn) return;
        document.querySelectorAll(".emoji-tile").forEach(b => {
            b.classList.remove("active");
            b.setAttribute("aria-pressed", "false");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-pressed", "true");
    });

    document.getElementById("ngAddMemberBtn").addEventListener("click", () => {
        document.getElementById("ngAddRow").classList.remove("hidden");
        document.getElementById("ngMemberInput").focus();
    });

    document.getElementById("ngConfirmMember").addEventListener("click", () => ngCommitMember());

    document.getElementById("ngMemberInput").addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); ngCommitMember(); }
    });

    document.getElementById("newGroupForm").addEventListener("submit", async e => {
        e.preventDefault();
        const errEl   = document.getElementById("ngMembersError");
        const rawName = document.getElementById("ngGroupName").value.trim();
        const emoji   = document.querySelector(".emoji-tile.active")?.dataset.emoji || "";
        const rawWa   = document.getElementById("ngWhatsappNumber").value.trim();

        // also commit any unsubmitted text sitting in the member input
        const pendingMember = document.getElementById("ngMemberInput").value.trim();
        if (pendingMember && !ngMembers.map(m => m.toLowerCase()).includes(pendingMember.toLowerCase())) {
            ngMembers.push(pendingMember);
        }

        if (!rawName) {
            errEl.textContent = "Please enter a group name.";
            document.getElementById("ngGroupName").focus();
            return;
        }

        // normalize WhatsApp number if provided (digits only; default 91 for 10-digit Indian mobile numbers)
        let waDigits = "";
        if (rawWa) {
            waDigits = rawWa.replace(/\D/g, "");
            if (waDigits.length === 10 && /^[6-9]/.test(waDigits)) {
                waDigits = "91" + waDigits;
            }
            if (waDigits.length < 10 || waDigits.length > 15) {
                errEl.textContent = "Enter a valid WhatsApp number with country code.";
                document.getElementById("ngWhatsappNumber").focus();
                return;
            }
        }
        errEl.textContent = "";

        const groupName = emoji ? `${emoji} ${rawName}` : rawName;
        const id = "grp_" + Date.now();
        appState.groups[id] = {
            name: groupName,
            members: [...ngMembers],
            expenses: [],
            settled: [],
            ...(waDigits ? { whatsapp: waDigits } : {})
        };
        appState.activeGroupId = id;
        const membersCopy = [...ngMembers];
        ngMembers = [];
        saveState();
        document.getElementById("newGroupModal").classList.add("hidden");

        // open pre-filled WhatsApp chat synchronously to preserve user gesture
        if (waDigits) {
            const lines = [
                `SplitLedger group created: ${groupName}`,
                membersCopy.length ? `Members: ${membersCopy.join(", ")}` : null,
                `Link: ${window.location.href}`
            ].filter(Boolean);
            const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(lines.join("\n"))}`;
            const popup = window.open(waUrl, "_blank", "noopener");
            if (!popup) {
                showToast("Group created. Open WhatsApp to send message.", "Open WhatsApp", () => {
                    window.open(waUrl, "_blank", "noopener");
                });
            }
        }

        await refreshUI().catch(console.error);
    });

    document.getElementById("btnAddMember").addEventListener("click", () => {
        if (typeof closeSidebar === "function") closeSidebar();
        const group = getActiveGroup();
        if (!group) {
            showToast("Create a group before adding members.", "New group", openNewGroupModal);
            return;
        }

        const totalSpent = group.expenses.reduce((s, e) => s + parseFloat(e.amount || 0), 0);
        const n          = group.members.length;
        const newShare   = n > 0 ? totalSpent / (n + 1) : 0;

        document.getElementById("addMemberForm").reset();
        document.getElementById("amName").value              = "";
        document.getElementById("amNameError").textContent   = "";
        document.getElementById("amContribError").textContent = "";
        document.getElementById("amNamePreview").textContent  = "this person";
        document.getElementById("amNamePreview2").textContent = "this person";

        document.getElementById("amOptNo").classList.add("active");
        document.getElementById("amOptYes").classList.remove("active");
        document.getElementById("amContribSection").classList.add("hidden");

        document.getElementById("amSplitAll").classList.add("active");
        document.getElementById("amSplitCustom").classList.remove("active");
        document.getElementById("amCustomSplitList").classList.add("hidden");

        const customList = document.getElementById("amCustomSplitList");
        customList.innerHTML = "";
        group.members.forEach(m => {
            const avCls = avatarClass(m);
            const label = document.createElement("label");
            label.className = "am-custom-chip";
            label.innerHTML = `
                <input type="checkbox" class="am-split-check" value="${escHtml(m)}" checked>
                <span class="split-row-avatar ${avCls}" style="width:20px;height:20px;font-size:10px;">${escHtml(initials(m))}</span>
                <span>${escHtml(m)}</span>
            `;
            customList.appendChild(label);
        });

        const shareSection = document.getElementById("amShareTotalSection");
        if (totalSpent > 0 && n > 0) {
            shareSection.classList.remove("hidden");
            document.getElementById("amGroupTotalDisplay").textContent = `₹${totalSpent.toFixed(2)}`;
            document.getElementById("amShareAmtDisplay").textContent   = `₹${newShare.toFixed(2)}`;
            document.getElementById("amShareNo").classList.add("active");
            document.getElementById("amShareYes").classList.remove("active");
        } else {
            shareSection.classList.add("hidden");
        }

        document.getElementById("addMemberModal").classList.remove("hidden");
        setTimeout(() => document.getElementById("amName").focus(), 200);
    });

    document.getElementById("amName").addEventListener("input", e => {
        const val = e.target.value.trim();
        document.getElementById("amNamePreview").textContent  = val || "this person";
        document.getElementById("amNamePreview2").textContent = val || "this person";
    });

    document.getElementById("amOptNo").addEventListener("click", () => {
        document.getElementById("amOptNo").classList.add("active");
        document.getElementById("amOptYes").classList.remove("active");
        document.getElementById("amContribSection").classList.add("hidden");
    });

    document.getElementById("amOptYes").addEventListener("click", () => {
        document.getElementById("amOptYes").classList.add("active");
        document.getElementById("amOptNo").classList.remove("active");
        document.getElementById("amContribSection").classList.remove("hidden");
        setTimeout(() => document.getElementById("amContribDesc").focus(), 80);
    });

    document.getElementById("amSplitAll").addEventListener("click", () => {
        document.getElementById("amSplitAll").classList.add("active");
        document.getElementById("amSplitCustom").classList.remove("active");
        document.getElementById("amCustomSplitList").classList.add("hidden");
    });

    document.getElementById("amSplitCustom").addEventListener("click", () => {
        document.getElementById("amSplitCustom").classList.add("active");
        document.getElementById("amSplitAll").classList.remove("active");
        document.getElementById("amCustomSplitList").classList.remove("hidden");
    });

    document.getElementById("amShareNo").addEventListener("click", () => {
        document.getElementById("amShareNo").classList.add("active");
        document.getElementById("amShareYes").classList.remove("active");
    });

    document.getElementById("amShareYes").addEventListener("click", () => {
        document.getElementById("amShareYes").classList.add("active");
        document.getElementById("amShareNo").classList.remove("active");
    });

    document.getElementById("addMemberForm").addEventListener("submit", async e => {
        e.preventDefault();
        const group = getActiveGroup();
        if (!group) return;

        const nameEl     = document.getElementById("amName");
        const nameErrEl  = document.getElementById("amNameError");
        const contribErr = document.getElementById("amContribError");
        const name       = nameEl.value.trim();

        nameErrEl.textContent  = "";
        contribErr.textContent = "";

        if (!name) { nameErrEl.textContent = "Please enter a name."; return; }
        if (group.members.map(m => m.toLowerCase()).includes(name.toLowerCase())) {
            nameErrEl.textContent = `"${name}" is already in this group.`;
            return;
        }

        const hasPaid    = document.getElementById("amOptYes").classList.contains("active");
        const shareTotal = document.getElementById("amShareYes") &&
                           document.getElementById("amShareYes").classList.contains("active");
        const existingMembers = [...group.members];

        group.members.push(name);

        if (hasPaid) {
            const amt  = parseFloat(document.getElementById("amContribAmt").value);
            const desc = document.getElementById("amContribDesc").value.trim() || `${name}'s payment`;
            const cat  = document.getElementById("amContribCat").value;

            if (!amt || amt <= 0) {
                group.members.pop();
                contribErr.textContent = "Enter an amount greater than ₹0.";
                return;
            }

            const splitAll = document.getElementById("amSplitAll").classList.contains("active");
            let splitMembers;
            if (splitAll) {
                splitMembers = [...group.members];
            } else {
                splitMembers = [...document.querySelectorAll(".am-split-check:checked")].map(cb => cb.value);
                if (!splitMembers.includes(name)) splitMembers.push(name);
                if (splitMembers.length === 0) {
                    group.members.pop();
                    contribErr.textContent = "Select at least one person to split with.";
                    return;
                }
            }

            const share  = parseFloat((amt / splitMembers.length).toFixed(2));
            let running  = 0;
            const splits = {};
            splitMembers.forEach((m, idx) => {
                if (idx === splitMembers.length - 1) {
                    splits[m] = parseFloat((amt - running).toFixed(2));
                } else { splits[m] = share; running += share; }
            });

            group.expenses.push({
                id: "exp_" + Date.now(),
                title: desc, amount: amt, category: cat,
                payer: name, splits,
                date: new Date().toISOString().split("T")[0]
            });
        }

        if (shareTotal && existingMembers.length > 0) {
            const totalSpent = group.expenses
                .filter(ex => ex.payer !== name)
                .reduce((s, ex) => s + parseFloat(ex.amount || 0), 0);

            if (totalSpent > 0) {
                const n              = existingMembers.length;
                const newMemberShare = totalSpent / (n + 1);
                const perMemberAmt   = newMemberShare / n;
                const today          = new Date().toISOString().split("T")[0];
                let distributed      = 0;

                existingMembers.forEach((m, idx) => {
                    const isLast  = idx === existingMembers.length - 1;
                    const thisAmt = isLast
                        ? parseFloat((newMemberShare - distributed).toFixed(2))
                        : parseFloat(perMemberAmt.toFixed(2));

                    if (thisAmt <= 0) return;
                    distributed += thisAmt;

                    group.expenses.push({
                        id:       `exp_share_${Date.now()}_${idx}`,
                        title:    `${name} joined — past share`,
                        amount:   thisAmt,
                        category: "Other",
                        payer:    m,
                        splits:   { [name]: thisAmt },
                        date:     today
                    });
                });
            }
        }

        saveState();
        document.getElementById("addMemberModal").classList.add("hidden");
        await refreshUI().catch(console.error);
    });

    function openExpenseModal() {
        if (typeof closeSidebar === "function") closeSidebar();
        const group = getActiveGroup();
        if (!group) {
            showToast("Create a group before adding expenses.", "New group", openNewGroupModal);
            return;
        }
        if (group.members.length === 0) {
            showToast("Add a member first to log an expense.", "+ Add member", () => {
                document.getElementById("btnAddMember").click();
            });
            return;
        }
        document.getElementById("expenseForm").reset();
        document.getElementById("splitValidationMsg").textContent = "";
        document.getElementById("expPayerError").textContent = "";
        document.getElementById("quickAddMemberRow").classList.add("hidden");
        document.getElementById("quickAddMemberInput").value = "";
        renderSplitInputs();
        document.getElementById("expenseModal").classList.remove("hidden");
        setTimeout(() => document.getElementById("expTitle").focus(), 100);
    }

    document.getElementById("fabAddExpense").addEventListener("click", openExpenseModal);

    document.querySelectorAll(".close-modal").forEach(btn => {
        btn.addEventListener("click", () => {
            document.getElementById(btn.dataset.target).classList.add("hidden");
        });
    });

    document.querySelectorAll(".modal").forEach(modal => {
        modal.addEventListener("click", e => {
            if (e.target === modal) modal.classList.add("hidden");
        });
    });

    document.getElementById("splitType").addEventListener("change", renderSplitInputs);
    document.getElementById("filterPayer").addEventListener("change", renderExpenses);
    document.getElementById("filterCategory").addEventListener("change", renderExpenses);

    document.getElementById("expPayer").addEventListener("change", e => {
        const quickRow = document.getElementById("quickAddMemberRow");
        if (e.target.value === "__add_new__") {
            quickRow.classList.remove("hidden");
            document.getElementById("quickAddMemberInput").focus();
        } else {
            quickRow.classList.add("hidden");
        }
    });

    function commitQuickAddMember() {
        const input  = document.getElementById("quickAddMemberInput");
        const errEl  = document.getElementById("expPayerError");
        const name   = input.value.trim();
        errEl.textContent = "";

        if (!name) { errEl.textContent = "Enter a name."; return; }

        const group = getActiveGroup();
        if (!group) return;

        if (group.members.map(m => m.toLowerCase()).includes(name.toLowerCase())) {
            errEl.textContent = `"${name}" is already in this group.`;
            return;
        }

        group.members.push(name);
        saveState();
        renderSelectors();
        renderSplitInputs();

        document.getElementById("expPayer").value = name;
        document.getElementById("quickAddMemberRow").classList.add("hidden");
        input.value = "";
    }

    document.getElementById("quickAddMemberConfirm").addEventListener("click", commitQuickAddMember);
    document.getElementById("quickAddMemberInput").addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); commitQuickAddMember(); }
        if (e.key === "Escape") {
            document.getElementById("quickAddMemberRow").classList.add("hidden");
            document.getElementById("expPayer").value = document.getElementById("expPayer").options[0]?.value || "";
        }
    });

    document.getElementById("expenseForm").addEventListener("submit", e => {
        e.preventDefault();

        const title     = document.getElementById("expTitle").value.trim();
        const amount    = parseFloat(document.getElementById("expAmount").value);
        const category  = document.getElementById("expCategory").value;
        const payer     = document.getElementById("expPayer").value;
        const splitType = document.getElementById("splitType").value;
        const errEl     = document.getElementById("splitValidationMsg");
        const payerErr  = document.getElementById("expPayerError");

        errEl.textContent    = "";
        payerErr.textContent = "";

        if (!title) {
            errEl.textContent = "Please enter a description.";
            document.getElementById("expTitle").focus();
            return;
        }
        if (!amount || amount <= 0 || isNaN(amount)) {
            errEl.textContent = "Enter an amount greater than ₹0.";
            document.getElementById("expAmount").focus();
            return;
        }
        if (!payer || payer === "__add_new__") {
            payerErr.textContent = "Please select who paid.";
            return;
        }

        let splits = {};

        if (splitType === "equal") {
            const checked = [...document.querySelectorAll(".split-check:checked")].map(el => el.value);
            if (checked.length === 0) { errEl.textContent = "Select at least one member to split with."; return; }
            const share = parseFloat((amount / checked.length).toFixed(2));
            let running = 0;
            checked.forEach((m, idx) => {
                if (idx === checked.length - 1) {
                    splits[m] = parseFloat((amount - running).toFixed(2));
                } else {
                    splits[m] = share;
                    running += share;
                }
            });
        } else if (splitType === "exact") {
            let sum = 0;
            document.querySelectorAll(".split-val").forEach(inp => {
                const val = parseFloat(inp.value) || 0;
                if (val > 0) splits[inp.dataset.member] = val;
                sum += val;
            });
            if (Object.keys(splits).length === 0) { errEl.textContent = "Enter at least one amount."; return; }
            if (Math.abs(sum - amount) > 0.05) {
                errEl.textContent = `Amounts (₹${sum.toFixed(2)}) must equal total (₹${amount.toFixed(2)}).`;
                return;
            }
        } else if (splitType === "percent") {
            let pctSum = 0;
            document.querySelectorAll(".split-val").forEach(inp => {
                const pct = parseFloat(inp.value) || 0;
                if (pct > 0) splits[inp.dataset.member] = parseFloat(((pct / 100) * amount).toFixed(2));
                pctSum += pct;
            });
            if (Object.keys(splits).length === 0) { errEl.textContent = "Enter at least one percentage."; return; }
            if (Math.abs(pctSum - 100) > 0.1) {
                errEl.textContent = `Percentages (${pctSum.toFixed(1)}%) must add up to 100%.`;
                return;
            }
        }

        const group = getActiveGroup();
        if (!group) return;

        group.expenses.push({
            id: "exp_" + Date.now(),
            title, amount, category, payer, splits,
            date: new Date().toISOString().split("T")[0]
        });

        saveState();
        document.getElementById("expenseModal").classList.add("hidden");
        refreshUI().catch(console.error);
    });

    document.getElementById("btnExportCSV").addEventListener("click", async () => {
        const group = getActiveGroup();
        if (!group || group.expenses.length === 0) {
            showToast("No expenses to export yet.");
            return;
        }
        try {
            const res = await fetch("/api/export/excel", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    group_name: group.name,
                    members:    group.members,
                    expenses:   group.expenses,
                    settled:    group.settled,
                    site_url:   window.location.origin
                })
            });
            if (!res.ok) {
                const msg = res.status === 404
                    ? "Server update needed — restart python app.py."
                    : `Could not export Excel file (${res.status}).`;
                showToast(msg);
                return;
            }
            const blob = await res.blob();
            const url  = window.URL.createObjectURL(blob);
            const a    = document.createElement("a");
            a.href = url;
            a.download = `${group.name.replace(/\s+/g, "_")}_SplitLedger.xlsx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => window.URL.revokeObjectURL(url), 1500);
        } catch (err) {
            console.error("Excel export error:", err);
            showToast("Could not export Excel file.");
        }
    });

    let pendingResetAction = null;

    const RESET_OPTS = {
        expenses: {
            msg: "Delete all expenses and settlements in this group? Members will stay."
        },
        group: {
            msg: "Remove all members, expenses, and settlements from this group?"
        },
        all: {
            msg: "Delete all groups and saved data? This cannot be undone."
        }
    };

    function openResetModal() {
        if (typeof closeSidebar === "function") closeSidebar();
        const hasGroup = Boolean(getActiveGroup());
        document.getElementById("resetOptExpenses").disabled = !hasGroup;
        document.getElementById("resetOptGroup").disabled = !hasGroup;
        pendingResetAction = null;
        document.getElementById("resetConfirmStep").classList.add("hidden");
        document.getElementById("resetModal").classList.remove("hidden");
    }

    function showResetConfirm(action) {
        pendingResetAction = action;
        const cfg = RESET_OPTS[action];
        document.getElementById("resetConfirmMsg").textContent = cfg.msg;
        document.getElementById("resetConfirmStep").classList.remove("hidden");
        document.getElementById("resetConfirmStep").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    function executeReset() {
        const group = getActiveGroup();
        switch (pendingResetAction) {
            case "expenses":
                if (group) {
                    group.expenses = [];
                    group.settled  = [];
                }
                break;
            case "group":
                if (group) {
                    group.members  = [];
                    group.expenses = [];
                    group.settled  = [];
                }
                break;
            case "all":
                appState = { activeGroupId: null, groups: {} };
                break;
        }
        saveState();
        document.getElementById("resetModal").classList.add("hidden");
        refreshUI().catch(console.error);
    }

    document.getElementById("btnReset").addEventListener("click", openResetModal);
    document.getElementById("resetOptExpenses").addEventListener("click", () => showResetConfirm("expenses"));
    document.getElementById("resetOptGroup").addEventListener("click",    () => showResetConfirm("group"));
    document.getElementById("resetOptAll").addEventListener("click",      () => showResetConfirm("all"));

    document.getElementById("resetCancelBtn").addEventListener("click", () => {
        pendingResetAction = null;
        document.getElementById("resetConfirmStep").classList.add("hidden");
    });

    document.getElementById("resetConfirmBtn").addEventListener("click", executeReset);
});
