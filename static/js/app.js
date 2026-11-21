const STORAGE_KEY = "splitledger_data_v1";

let appState = {
    activeGroupId: "default",
    groups: {
        default: {
            name: "✈️ Goa Trip",
            members: ["Aarav", "Riya", "Kabir"],
            expenses: [],
            settled: []
        }
    }
};

// ── XSS sanitizer ────────────────────────────────────────────────
function escHtml(s) {
    return String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// ── Helpers ───────────────────────────────────────────────────────
const AV_COLORS = 8; // matches av-0 … av-7 in CSS

function avatarClass(name) {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return `av-${h % AV_COLORS}`;
}

function initials(name) {
    return name.trim().split(/\s+/).map(w => w[0]).join("").toUpperCase().slice(0, 2);
}

const CAT_ICONS = {
    Food:      "🍕",
    Travel:    "🚗",
    Stay:      "🏠",
    Utilities: "💡",
    Other:     "📦"
};

function catIcon(cat) { return CAT_ICONS[cat] || "📦"; }

// ── State persistence ─────────────────────────────────────────────
function loadState() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
        try { appState = JSON.parse(saved); }
        catch (e) { console.error("Failed to parse localStorage", e); }
    } else {
        saveState();
    }
}

function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
}

function getActiveGroup() {
    return appState.groups[appState.activeGroupId];
}

// ── Render: Group Selector & Payer dropdowns ──────────────────────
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

    const group = getActiveGroup();
    const filterPayer = document.getElementById("filterPayer");
    const expPayer    = document.getElementById("expPayer");

    filterPayer.innerHTML = `<option value="ALL">All Payers</option>`;
    expPayer.innerHTML = "";

    group.members.forEach(m => {
        filterPayer.innerHTML += `<option value="${escHtml(m)}">${escHtml(m)}</option>`;
        expPayer.innerHTML    += `<option value="${escHtml(m)}">${escHtml(m)}</option>`;
    });
}

// ── Render: Settlement engine call ────────────────────────────────
async function syncWithEngine() {
    const group = getActiveGroup();
    try {
        const res    = await fetch("/api/settle", {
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

        // Member badges with avatar + balance
        // Settled members (|balance| ≤ 0.01) are shown dimmed at the bottom
        const memberList = document.getElementById("memberList");
        memberList.innerHTML = "";

        const unsettled = group.members.filter(m => Math.abs(data.balances[m] || 0) > 0.01);
        const settled   = group.members.filter(m => Math.abs(data.balances[m] || 0) <= 0.01);

        const renderBadge = (m, isSettled) => {
            const bal   = data.balances[m] || 0;
            const cls   = bal > 0 ? "bal-pos" : (bal < 0 ? "bal-neg" : "bal-zero");
            const sign  = bal > 0 ? "+" : "";
            const avCls = avatarClass(m);

            const badge = document.createElement("div");
            badge.className = "member-badge" + (isSettled ? " member-settled" : "");
            badge.innerHTML = `
                <div class="member-avatar ${avCls}">${escHtml(initials(m))}</div>
                <span class="member-name">${escHtml(m)}</span>
                ${isSettled
                    ? `<span class="badge-settled-tag">✅ Settled</span>`
                    : `<span class="${cls}">${sign}₹${Math.abs(bal).toFixed(2)}</span>`
                }
                <button class="btn-delete-member" title="Remove ${escHtml(m)} from group" aria-label="Remove ${escHtml(m)}">🗑</button>
            `;
            badge.querySelector(".btn-delete-member").addEventListener("click", () => {
                deleteMember(m);
            });
            memberList.appendChild(badge);
        };

        unsettled.forEach(m => renderBadge(m, false));
        settled.forEach(m   => renderBadge(m, true));

        if (group.members.length === 0) {
            memberList.innerHTML = `<p class="empty-msg">No members yet. Add some!</p>`;
        }

        // Settlement rows
        const settlementList = document.getElementById("settlementList");
        if (data.transfers.length === 0) {
            settlementList.innerHTML = `<p class="empty-msg">🎉 All settled up!</p>`;
        } else {
            settlementList.innerHTML = "";
            data.transfers.forEach(tx => {
                const div = document.createElement("div");
                div.className = "settlement-item";
                div.innerHTML = `
                    <div class="member-avatar ${avatarClass(tx.from)}" style="width:28px;height:28px;font-size:0.65rem;">${escHtml(initials(tx.from))}</div>
                    <div class="settlement-names">
                        <span>${escHtml(tx.from)}</span>
                        <span class="settlement-arrow">→</span>
                        <span>${escHtml(tx.to)}</span>
                        <div class="settlement-amt">₹${tx.amount.toFixed(2)}</div>
                    </div>
                    <button class="btn-settle">✓ Done</button>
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
            `<p class="empty-msg" style="color:var(--red);">⚠️ Could not load settlements.</p>`;
    }
}

// ── Render: Expense list ──────────────────────────────────────────
function renderExpenses() {
    const group      = getActiveGroup();
    const payerFilter = document.getElementById("filterPayer").value;
    const catFilter   = document.getElementById("filterCategory").value;
    const expenseList = document.getElementById("expenseList");

    const filtered = group.expenses.filter(exp => {
        const okPayer = payerFilter === "ALL" || exp.payer === payerFilter;
        const okCat   = catFilter   === "ALL" || exp.category === catFilter;
        return okPayer && okCat;
    });

    if (filtered.length === 0) {
        expenseList.innerHTML = `<p class="empty-msg">No expenses yet — tap ＋ to add one!</p>`;
        return;
    }

    expenseList.innerHTML = "";
    filtered.slice().reverse().forEach(exp => {
        const div = document.createElement("div");
        div.className = "expense-item";
        const avCls = avatarClass(exp.payer);
        div.innerHTML = `
            <span class="exp-icon">${catIcon(exp.category)}</span>
            <div class="exp-left">
                <div class="exp-title">${escHtml(exp.title)}</div>
                <div class="exp-meta">
                    <span class="cat-dot cat-${escHtml(exp.category)}"></span>
                    ${escHtml(exp.category)} &nbsp;·&nbsp;
                    <span style="display:inline-flex;align-items:center;gap:4px;">
                        <span style="display:inline-flex;width:14px;height:14px;border-radius:50%;align-items:center;justify-content:center;font-size:0.5rem;font-weight:900;color:#fff;" class="${avCls}">${escHtml(initials(exp.payer))}</span>
                        ${escHtml(exp.payer)}
                    </span>
                    &nbsp;·&nbsp; ${escHtml(exp.date)}
                </div>
            </div>
            <div class="exp-right">
                <div class="exp-amount">₹${parseFloat(exp.amount).toFixed(2)}</div>
                <button class="btn-del">✕ delete</button>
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

// ── Render: Split inputs ──────────────────────────────────────────
function renderSplitInputs() {
    const group    = getActiveGroup();
    const splitType = document.getElementById("splitType").value;
    const container = document.getElementById("splitInputsContainer");
    container.innerHTML = "";

    if (splitType === "equal") {
        group.members.forEach(m => {
            const avCls = avatarClass(m);
            container.innerHTML += `
                <div class="split-row">
                    <label class="split-row-name">
                        <input type="checkbox" class="split-check" value="${escHtml(m)}" checked>
                        <span class="split-row-avatar ${avCls}">${escHtml(initials(m))}</span>
                        ${escHtml(m)}
                    </label>
                    <span class="split-share-label">Equal share</span>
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
                        ${escHtml(m)}
                    </span>
                    <input type="number" step="0.01" min="0" class="split-val" data-member="${escHtml(m)}" placeholder="0 ${unit}">
                </div>
            `;
        });
    }
}

// ── Full UI refresh ───────────────────────────────────────────────
async function refreshUI() {
    renderSelectors();
    renderExpenses();
    await syncWithEngine();
}

// ── New Group modal state ─────────────────────────────────────────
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

// ── Delete a member from the active group ─────────────────────────
function deleteMember(name) {
    const group = getActiveGroup();

    const hasExpenses = group.expenses.some(
        ex => ex.payer === name || (ex.splits && name in ex.splits)
    );
    const confirmMsg = hasExpenses
        ? `Remove "${name}" from the group?\n\nTheir paid expenses are kept, but their share entries will be removed and any unsettled balances cleared.`
        : `Remove "${name}" from the group?`;

    if (!confirm(confirmMsg)) return;

    // Remove from members
    group.members = group.members.filter(m => m !== name);

    // Strip them from every expense split
    group.expenses.forEach(ex => {
        if (ex.splits && name in ex.splits) {
            delete ex.splits[name];
        }
    });

    // Remove settled transactions involving them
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

// ── DOMContentLoaded ──────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
    loadState();
    refreshUI().catch(console.error);

    // Group selector change
    document.getElementById("groupSelect").addEventListener("change", e => {
        appState.activeGroupId = e.target.value;
        saveState();
        refreshUI().catch(console.error);
    });

    // ── Open New Group modal ──
    document.getElementById("btnNewGroup").addEventListener("click", () => {
        ngMembers = [];
        document.getElementById("newGroupForm").reset();
        document.getElementById("ngMemberList").innerHTML = "";
        document.getElementById("ngMemberCount").textContent = "0";
        document.getElementById("ngMembersError").textContent = "";
        document.getElementById("ngAddRow").classList.add("hidden");
        document.getElementById("ngMemberInput").value = "";
        document.querySelectorAll(".emoji-tile").forEach(b => b.classList.remove("active"));
        document.querySelector(".emoji-tile[data-emoji='✈️']").classList.add("active");
        document.getElementById("newGroupModal").classList.remove("hidden");
    });

    // Emoji picker
    document.getElementById("emojiPicker").addEventListener("click", e => {
        const btn = e.target.closest(".emoji-tile");
        if (!btn) return;
        document.querySelectorAll(".emoji-tile").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
    });

    // Show add-member row
    document.getElementById("ngAddMemberBtn").addEventListener("click", () => {
        document.getElementById("ngAddRow").classList.remove("hidden");
        document.getElementById("ngMemberInput").focus();
    });

    document.getElementById("ngConfirmMember").addEventListener("click", () => ngCommitMember());

    document.getElementById("ngMemberInput").addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); ngCommitMember(); }
    });

    // New Group submit
    document.getElementById("newGroupForm").addEventListener("submit", async e => {
        e.preventDefault();
        const errEl   = document.getElementById("ngMembersError");
        const rawName = document.getElementById("ngGroupName").value.trim();
        const emoji   = document.querySelector(".emoji-tile.active")?.dataset.emoji || "👥";

        if (ngMembers.length < 2) {
            errEl.textContent = "Add at least 2 members.";
            return;
        }
        errEl.textContent = "";

        const id = "grp_" + Date.now();
        appState.groups[id] = {
            name: `${emoji} ${rawName}`,
            members: [...ngMembers],
            expenses: [],
            settled: []
        };
        appState.activeGroupId = id;
        ngMembers = [];
        saveState();
        document.getElementById("newGroupModal").classList.add("hidden");
        await refreshUI().catch(console.error);
    });

    // Add Member (now opens proper modal)
    document.getElementById("btnAddMember").addEventListener("click", () => {
        const group      = getActiveGroup();
        const totalSpent = group.expenses.reduce((s, e) => s + parseFloat(e.amount || 0), 0);
        const n          = group.members.length;
        const newShare   = n > 0 ? totalSpent / (n + 1) : 0;

        // Reset form
        document.getElementById("addMemberForm").reset();
        document.getElementById("amName").value              = "";
        document.getElementById("amNameError").textContent   = "";
        document.getElementById("amContribError").textContent = "";
        document.getElementById("amNamePreview").textContent  = "this person";
        document.getElementById("amNamePreview2").textContent = "this person";

        // Reset contribution toggle → "No"
        document.getElementById("amOptNo").classList.add("active");
        document.getElementById("amOptYes").classList.remove("active");
        document.getElementById("amContribSection").classList.add("hidden");

        // Reset split to "Everyone"
        document.getElementById("amSplitAll").classList.add("active");
        document.getElementById("amSplitCustom").classList.remove("active");
        document.getElementById("amCustomSplitList").classList.add("hidden");

        // Build custom-split member checkboxes (existing members only)
        const customList = document.getElementById("amCustomSplitList");
        customList.innerHTML = "";
        group.members.forEach(m => {
            const avCls = avatarClass(m);
            const label = document.createElement("label");
            label.className = "am-custom-chip";
            label.innerHTML = `
                <input type="checkbox" class="am-split-check" value="${escHtml(m)}" checked>
                <span class="split-row-avatar ${avCls}" style="width:20px;height:20px;font-size:0.55rem;">${escHtml(initials(m))}</span>
                ${escHtml(m)}
            `;
            customList.appendChild(label);
        });

        // "Share group total?" section — only show if there are existing expenses
        const shareSection = document.getElementById("amShareTotalSection");
        if (totalSpent > 0 && n > 0) {
            shareSection.classList.remove("hidden");
            document.getElementById("amGroupTotalDisplay").textContent = `₹${totalSpent.toFixed(2)}`;
            document.getElementById("amShareAmtDisplay").textContent   = `₹${newShare.toFixed(2)}`;
            // Reset to "Fresh start"
            document.getElementById("amShareNo").classList.add("active");
            document.getElementById("amShareYes").classList.remove("active");
        } else {
            shareSection.classList.add("hidden");
        }

        document.getElementById("addMemberModal").classList.remove("hidden");
        setTimeout(() => document.getElementById("amName").focus(), 320);
    });

    // Live-update the name preview in the question
    document.getElementById("amName").addEventListener("input", e => {
        const val = e.target.value.trim();
        document.getElementById("amNamePreview").textContent  = val || "this person";
        document.getElementById("amNamePreview2").textContent = val || "this person";
    });

    // Toggle "Nope / Yes they paid"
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

    // Toggle "Everyone / Custom" split buttons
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

    // Toggle "Fresh start / Include in past total"
    document.getElementById("amShareNo").addEventListener("click", () => {
        document.getElementById("amShareNo").classList.add("active");
        document.getElementById("amShareYes").classList.remove("active");
    });

    document.getElementById("amShareYes").addEventListener("click", () => {
        document.getElementById("amShareYes").classList.add("active");
        document.getElementById("amShareNo").classList.remove("active");
    });

    // Add Member form submit
    document.getElementById("addMemberForm").addEventListener("submit", async e => {
        e.preventDefault();
        const group      = getActiveGroup();
        const nameEl     = document.getElementById("amName");
        const nameErrEl  = document.getElementById("amNameError");
        const contribErr = document.getElementById("amContribError");
        const name       = nameEl.value.trim();

        nameErrEl.textContent  = "";
        contribErr.textContent = "";

        // Validate name
        if (!name) { nameErrEl.textContent = "Please enter a name."; return; }
        if (group.members.map(m => m.toLowerCase()).includes(name.toLowerCase())) {
            nameErrEl.textContent = `"${name}" is already in this group.`;
            return;
        }

        const hasPaid    = document.getElementById("amOptYes").classList.contains("active");
        const shareTotal = document.getElementById("amShareYes") &&
                           document.getElementById("amShareYes").classList.contains("active");
        const existingMembers = [...group.members]; // snapshot before push

        // ── 1. Add the member ──────────────────────────────────────────
        group.members.push(name);

        // ── 2. Record their own contribution (if any) ──────────────────
        if (hasPaid) {
            const amt  = parseFloat(document.getElementById("amContribAmt").value);
            const desc = document.getElementById("amContribDesc").value.trim() || `${name}'s contribution`;
            const cat  = document.getElementById("amContribCat").value;

            if (!amt || amt <= 0) {
                group.members.pop(); // undo add
                contribErr.textContent = "Enter the amount they paid (must be > ₹0).";
                return;
            }

            // Determine split members
            const splitAll = document.getElementById("amSplitAll").classList.contains("active");
            let splitMembers;
            if (splitAll) {
                splitMembers = [...group.members]; // everyone including new member
            } else {
                splitMembers = [...document.querySelectorAll(".am-split-check:checked")].map(cb => cb.value);
                if (!splitMembers.includes(name)) splitMembers.push(name);
                if (splitMembers.length === 0) {
                    group.members.pop();
                    contribErr.textContent = "Select at least one person to split with.";
                    return;
                }
            }

            // Equal split with penny correction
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

        // ── 3. Retroactively split existing group total with new member ─
        //   Math: each existing member fronted (newShare / n) for the new member.
        //   We create one tiny expense per existing member so each gets credited
        //   equally and the new member is debited their full fair share.
        if (shareTotal && existingMembers.length > 0) {
            // Only count expenses that existed before this member joined
            const totalSpent = group.expenses
                .filter(ex => ex.payer !== name)
                .reduce((s, ex) => s + parseFloat(ex.amount || 0), 0);

            if (totalSpent > 0) {
                const n              = existingMembers.length;
                const newMemberShare = totalSpent / (n + 1); // new member's fair share
                const perMemberAmt   = newMemberShare / n;   // each existing member recoups this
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
                        title:    `${name} joins — group share`,
                        amount:   thisAmt,
                        category: "Other",
                        payer:    m,                    // existing member is credited
                        splits:   { [name]: thisAmt }, // new member owes it back
                        date:     today
                    });
                });
            }
        }

        saveState();
        document.getElementById("addMemberModal").classList.add("hidden");
        await refreshUI().catch(console.error);
    });

    // FAB — open expense modal
    document.getElementById("fabAddExpense").addEventListener("click", () => {
        document.getElementById("expenseForm").reset();
        document.getElementById("splitValidationMsg").textContent = "";
        renderSplitInputs();
        document.getElementById("expenseModal").classList.remove("hidden");
    });

    // Close any modal via close-modal buttons
    document.querySelectorAll(".close-modal").forEach(btn => {
        btn.addEventListener("click", () => {
            document.getElementById(btn.dataset.target).classList.add("hidden");
        });
    });

    // Close modal on backdrop click
    document.querySelectorAll(".modal").forEach(modal => {
        modal.addEventListener("click", e => {
            if (e.target === modal) modal.classList.add("hidden");
        });
    });

    document.getElementById("splitType").addEventListener("change", renderSplitInputs);
    document.getElementById("filterPayer").addEventListener("change", renderExpenses);
    document.getElementById("filterCategory").addEventListener("change", renderExpenses);

    // Expense form submit
    document.getElementById("expenseForm").addEventListener("submit", e => {
        e.preventDefault();
        const title    = document.getElementById("expTitle").value.trim();
        const amount   = parseFloat(document.getElementById("expAmount").value);
        const category = document.getElementById("expCategory").value;
        const payer    = document.getElementById("expPayer").value;
        const splitType = document.getElementById("splitType").value;
        const errEl    = document.getElementById("splitValidationMsg");

        errEl.textContent = "";
        let splits = {};

        if (splitType === "equal") {
            const checked = [...document.querySelectorAll(".split-check:checked")].map(el => el.value);
            if (checked.length === 0) { errEl.textContent = "Select at least one member."; return; }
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
            if (Math.abs(pctSum - 100) > 0.1) {
                errEl.textContent = `Percentages (${pctSum.toFixed(1)}%) must add up to 100%.`;
                return;
            }
        }

        const group = getActiveGroup();
        group.expenses.push({
            id: "exp_" + Date.now(),
            title, amount, category, payer, splits,
            date: new Date().toISOString().split("T")[0]
        });

        saveState();
        document.getElementById("expenseModal").classList.add("hidden");
        refreshUI().catch(console.error);
    });

    // Export CSV
    document.getElementById("btnExportCSV").addEventListener("click", async () => {
        const group = getActiveGroup();
        const res = await fetch("/api/export/csv", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ group_name: group.name, expenses: group.expenses })
        });
        const blob = await res.blob();
        const url  = window.URL.createObjectURL(blob);
        const a    = document.createElement("a");
        a.href = url;
        a.download = `${group.name.replace(/\s+/g, "_")}_expenses.csv`;
        a.click();
        window.URL.revokeObjectURL(url);
    });

    // ── Fresh Start / Reset ──────────────────────────────────────────
    let pendingResetAction = null;

    const RESET_OPTS = {
        expenses: {
            label: "🧹 Clear Expenses Only",
            msg:   "This will permanently delete all expenses and settlements for this group. Members will stay. Are you sure?"
        },
        group: {
            label: "🗂️ Reset This Group",
            msg:   "This will remove ALL members, expenses and settlements from this group. The group name will stay. Are you sure?"
        },
        all: {
            label: "💣 Wipe Everything",
            msg:   "This will permanently delete ALL groups and ALL data across the entire app. The app will reset to day one. Are you absolutely sure?"
        }
    };

    function openResetModal() {
        pendingResetAction = null;
        document.getElementById("resetConfirmStep").classList.add("hidden");
        document.getElementById("resetModal").classList.remove("hidden");
    }

    function showResetConfirm(action) {
        pendingResetAction = action;
        const cfg = RESET_OPTS[action];
        document.getElementById("resetConfirmMsg").textContent = cfg.msg;
        document.getElementById("resetConfirmStep").classList.remove("hidden");
        // Scroll to confirm box
        document.getElementById("resetConfirmStep").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    function executeReset() {
        const group = getActiveGroup();
        switch (pendingResetAction) {
            case "expenses":
                group.expenses = [];
                group.settled  = [];
                break;
            case "group":
                group.members  = [];
                group.expenses = [];
                group.settled  = [];
                break;
            case "all":
                // Full wipe — reset to factory default
                appState = {
                    activeGroupId: "default",
                    groups: {
                        default: {
                            name: "✈️ Goa Trip",
                            members: ["Aarav", "Riya", "Kabir"],
                            expenses: [],
                            settled: []
                        }
                    }
                };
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
    // ── end Reset ────────────────────────────────────────────────────
});
