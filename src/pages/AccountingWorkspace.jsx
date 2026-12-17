import React, { useCallback, useEffect, useMemo, useState } from "react";
import { NavLink, useSearchParams } from "react-router-dom";
import { Activity, BookOpen, CalendarDays, CircleDollarSign, FileBarChart2, Landmark, Plus, RefreshCw, Wallet } from "lucide-react";
import toast from "react-hot-toast";
import AppLayout from "../components/AppLayout";
import { api } from "../api/client";
import { accountingApi } from "../api/accounting";
import AccountingOperations from "./AccountingOperations";

const TABS = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "expenses", label: "Expenses", icon: Wallet },
  { id: "operations", label: "More Finance", icon: Landmark },
  { id: "reports", label: "Reports", icon: FileBarChart2 },
];

const ADVANCED_TABS = [
  { id: "accounts", label: "Chart of Accounts" },
  { id: "journals", label: "Journal Entries" },
  { id: "periods", label: "Financial Periods" },
];

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 7)}-01`;
const money = (value) => `KES ${Number(value || 0).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rowsOf = (response) => {
  const data = response?.data;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
};
const errorMessage = (error) => {
  const data = error?.response?.data;
  if (typeof data === "string") return data;
  if (data?.detail) return data.detail;
  if (data?.error) return data.error;
  if (data && typeof data === "object") return Object.entries(data).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : value}`).join(" | ");
  return error?.message || "The request could not be completed.";
};

const styles = {
  page: { display: "grid", gap: 18, color: "var(--text, #172033)" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" },
  title: { margin: 0, fontSize: 25, fontWeight: 850 },
  muted: { color: "var(--muted, #64748b)", marginTop: 5, fontSize: 13 },
  tabs: { display: "flex", gap: 7, flexWrap: "wrap", borderBottom: "1px solid var(--border, #e2e8f0)", paddingBottom: 10 },
  tab: (active) => ({ display: "inline-flex", alignItems: "center", gap: 7, border: `1px solid ${active ? "var(--primary, #2563eb)" : "var(--border, #e2e8f0)"}`, background: active ? "rgba(37,99,235,.08)" : "white", color: active ? "var(--primary, #2563eb)" : "var(--text, #334155)", borderRadius: 9, padding: "9px 12px", fontWeight: 700, cursor: "pointer" }),
  card: { background: "white", border: "1px solid var(--border, #e2e8f0)", borderRadius: 13, padding: 17, minWidth: 0 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 12 },
  label: { display: "block", fontSize: 12, color: "#64748b", fontWeight: 700, marginBottom: 6 },
  input: { width: "100%", minWidth: 0, boxSizing: "border-box", border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px", background: "white", color: "#0f172a" },
  button: { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, border: 0, borderRadius: 8, padding: "9px 13px", background: "var(--primary, #2563eb)", color: "white", fontWeight: 750, cursor: "pointer" },
  secondary: { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, border: "1px solid #cbd5e1", borderRadius: 8, padding: "8px 11px", background: "white", color: "#334155", fontWeight: 700, cursor: "pointer" },
  tableWrap: { overflowX: "auto", width: "100%" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 650 },
  th: { textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", padding: "11px 10px", borderBottom: "1px solid #e2e8f0", whiteSpace: "nowrap" },
  td: { padding: "12px 10px", borderBottom: "1px solid #eef2f7", verticalAlign: "middle" },
};

function Table({ columns, rows, empty = "No records found." }) {
  return <div style={styles.tableWrap}><table style={styles.table}><thead><tr>{columns.map((column) => <th key={column.key} style={{ ...styles.th, textAlign: column.align || "left" }}>{column.label}</th>)}</tr></thead><tbody>{rows.length ? rows.map((row, index) => <tr key={row.id || row.pk || row.entry_number || index}>{columns.map((column) => <td key={column.key} style={{ ...styles.td, textAlign: column.align || "left" }}>{column.render ? column.render(row) : row[column.key] ?? "—"}</td>)}</tr>) : <tr><td colSpan={columns.length} style={{ ...styles.td, textAlign: "center", color: "#64748b", padding: 28 }}>{empty}</td></tr>}</tbody></table></div>;
}

function Metric({ label, value, hint, icon: Icon }) {
  return <div style={styles.card}><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#64748b", fontSize: 12, fontWeight: 750 }}>{label}<Icon size={18} /></div><div style={{ fontSize: 22, fontWeight: 850, marginTop: 13 }}>{value}</div>{hint && <div style={styles.muted}>{hint}</div>}</div>;
}

export default function AccountingWorkspace() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const activeTab = [...TABS, ...ADVANCED_TABS].some((tab) => tab.id === requestedTab) ? requestedTab : "overview";
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState("");
  const [startDate, setStartDate] = useState(monthStart);
  const [endDate, setEndDate] = useState(today);
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [journals, setJournals] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [periods, setPeriods] = useState([]);
  const [trialBalance, setTrialBalance] = useState([]);
  const [incomeStatement, setIncomeStatement] = useState(null);
  const [balanceSheet, setBalanceSheet] = useState(null);
  const [reportType, setReportType] = useState("income-statement");
  const [expenseFormOpen, setExpenseFormOpen] = useState(false);
  const [periodFormOpen, setPeriodFormOpen] = useState(false);
  const [expenseForm, setExpenseForm] = useState({ category: "", expense_date: today(), due_date: "", payee: "", description: "", reference: "", amount: "" });
  const [periodForm, setPeriodForm] = useState({ name: "", start_date: monthStart(), end_date: today() });

  const params = useMemo(() => ({ ...(branchId ? { branch_id: branchId } : {}) }), [branchId]);

  useEffect(() => {
    let alive = true;
    api.get("/api/branches/").then((response) => {
      if (alive) setBranches(rowsOf(response));
    }).catch((error) => {
      if (alive) toast.error(`Could not load branches: ${errorMessage(error)}`);
    });
    return () => { alive = false; };
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (activeTab === "overview") {
        const [tb, pnl, bs] = await Promise.all([
          accountingApi.getTrialBalance({ ...params, start_date: startDate, end_date: endDate }),
          accountingApi.getIncomeStatement({ ...params, start_date: startDate, end_date: endDate }),
          accountingApi.getBalanceSheet({ ...params, as_at: endDate }),
        ]);
        setTrialBalance(rowsOf(tb)); setIncomeStatement(pnl.data); setBalanceSheet(bs.data);
      } else if (activeTab === "accounts") {
        const response = await accountingApi.getAccounts(); setAccounts(rowsOf(response));
      } else if (activeTab === "journals") {
        const response = await accountingApi.getJournals(params); setJournals(rowsOf(response));
      } else if (activeTab === "reports") {
        if (reportType === "trial-balance") {
          const response = await accountingApi.getTrialBalance({ ...params, start_date: startDate, end_date: endDate }); setTrialBalance(rowsOf(response));
        } else if (reportType === "income-statement") {
          const response = await accountingApi.getIncomeStatement({ ...params, start_date: startDate, end_date: endDate }); setIncomeStatement(response.data);
        } else {
          const response = await accountingApi.getBalanceSheet({ ...params, as_at: endDate }); setBalanceSheet(response.data);
        }
      } else if (activeTab === "expenses") {
        const [expenseResponse, categoryResponse] = await Promise.all([accountingApi.getExpenses(params), accountingApi.getExpenseCategories()]);
        setExpenses(rowsOf(expenseResponse)); setCategories(rowsOf(categoryResponse));
      } else if (activeTab === "periods") {
        const response = await accountingApi.getPeriods(); setPeriods(rowsOf(response));
      }
    } catch (error) {
      toast.error(errorMessage(error));
    } finally { setLoading(false); }
  }, [activeTab, params, startDate, endDate, reportType]);

  useEffect(() => { loadData(); }, [loadData]);

  const createExpense = async (event) => {
    event.preventDefault();
    if (!branchId) { toast.error("Select a branch before recording an expense."); return; }
    try {
      await accountingApi.createExpense({ ...expenseForm, branch: Number(branchId), category: Number(expenseForm.category), amount: expenseForm.amount, due_date: expenseForm.due_date || null });
      toast.success("Expense saved as a draft."); setExpenseFormOpen(false);
      setExpenseForm({ category: "", expense_date: today(), due_date: "", payee: "", description: "", reference: "", amount: "" });
      await loadData();
    } catch (error) { toast.error(errorMessage(error)); }
  };

  const createPeriod = async (event) => {
    event.preventDefault();
    try { await accountingApi.createPeriod(periodForm); toast.success("Fiscal period created."); setPeriodFormOpen(false); await loadData(); }
    catch (error) { toast.error(errorMessage(error)); }
  };

  const expenseAction = async (expense, action) => {
    try {
      if (action === "approve") await accountingApi.approveExpense(expense.id);
      if (action === "pay") {
        const method = window.prompt("Payment method: CASH, MPESA, BANK, CARD or CHEQUE", "CASH");
        if (!method) return;
        const reference = window.prompt("Payment reference (optional)", "") || "";
        await accountingApi.payExpense(expense.id, { payment_method: method.toUpperCase(), payment_reference: reference });
      }
      if (action === "void") {
        const reason = window.prompt("Reason for voiding this expense:", "");
        if (!reason?.trim()) return;
        await accountingApi.voidExpense(expense.id, { reason: reason.trim() });
      }
      toast.success(`Expense ${action === "pay" ? "marked as paid" : `${action}d`}.`); await loadData();
    } catch (error) { toast.error(errorMessage(error)); }
  };

  const reverseJournal = async (entry) => {
    const reason = window.prompt(`Reason for reversing ${entry.entry_number}:`);
    if (!reason?.trim()) return;
    try {
      await accountingApi.reverseJournal(entry.id, { reason: reason.trim() });
      toast.success("Journal reversed with a linked reversal entry.");
      await loadData();
    } catch (error) { toast.error(errorMessage(error)); }
  };

  const closePeriod = async (period) => {
    if (!window.confirm(`Close fiscal period ${period.name}? This action cannot be undone here.`)) return;
    try { await accountingApi.closePeriod(period.id); toast.success("Fiscal period closed."); await loadData(); }
    catch (error) { toast.error(errorMessage(error)); }
  };

  const currencyColumn = (key, label) => ({ key, label, align: "right", render: (row) => money(row[key]) });
  const pageTitle = [...TABS, ...ADVANCED_TABS].find((tab) => tab.id === activeTab)?.label || "Business Finance";

  return <AppLayout title="Business Finance" subtitle="Understand and manage your business finances">
    <div style={styles.page}>
      <div style={styles.header}>
        <div><h1 style={styles.title}>Business Finance</h1><div style={styles.muted}>See how your business is performing and manage its money</div></div>
        <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          <select aria-label="Branch" value={branchId} onChange={(event) => setBranchId(event.target.value)} style={{ ...styles.input, width: 190 }}><option value="">All permitted branches</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
          <button type="button" style={styles.secondary} onClick={loadData} disabled={loading}><RefreshCw size={15} /> Refresh</button>
        </div>
      </div>
      <div style={styles.tabs} role="tablist" aria-label="Business finance sections">
        {TABS.map(({ id, label, icon: Icon }) => <button type="button" key={id} role="tab" aria-selected={activeTab === id} style={styles.tab(activeTab === id)} onClick={() => setSearchParams({ tab: id })}><Icon size={16} />{label}</button>)}
        <label style={{ display: "inline-flex", alignItems: "center" }}>
          <span className="sr-only">Advanced accounting</span>
          <select
            aria-label="Advanced accounting"
            value={ADVANCED_TABS.some((tab) => tab.id === activeTab) ? activeTab : ""}
            onChange={(event) => event.target.value && setSearchParams({ tab: event.target.value })}
            style={{ ...styles.input, width: 205, fontWeight: 700 }}
          >
            <option value="">Advanced accounting…</option>
            {ADVANCED_TABS.map((tab) => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
          </select>
        </label>
      </div>
      {(activeTab === "overview" || activeTab === "reports") && <div style={{ ...styles.card, display: "flex", alignItems: "end", gap: 12, flexWrap: "wrap" }}>
        <div><label style={styles.label}>From</label><input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} style={styles.input} /></div>
        <div><label style={styles.label}>To / As at</label><input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} style={styles.input} /></div>
        {activeTab === "reports" && <div><label style={styles.label}>Report</label><select value={reportType} onChange={(event) => setReportType(event.target.value)} style={styles.input}><option value="income-statement">Profit &amp; Loss</option><option value="balance-sheet">Business Financial Position</option><option value="trial-balance">Trial Balance (advanced)</option></select></div>}
        <button type="button" style={styles.button} onClick={loadData} disabled={loading}>Run report</button>
      </div>}
      {loading && <div style={{ color: "#64748b", fontSize: 13 }}>Loading {pageTitle.toLowerCase()}…</div>}

      {activeTab === "overview" && <>
        <div style={styles.grid}>
          <Metric label="Revenue" value={money(incomeStatement?.revenue)} hint={`${startDate} to ${endDate}`} icon={CircleDollarSign} />
          <Metric label="Expenses" value={money(incomeStatement?.expenses)} hint="Recognised expenses" icon={Wallet} />
          <Metric label="Net profit" value={money(incomeStatement?.net_profit)} hint="Revenue less expenses" icon={Activity} />
          <Metric label="Total assets" value={money(balanceSheet?.assets)} hint={`As at ${endDate}`} icon={Landmark} />
        </div>
        <div style={styles.grid}>
          <div style={styles.card}><div style={styles.label}>Liabilities</div><strong style={{ fontSize: 20 }}>{money(balanceSheet?.liabilities)}</strong></div>
          <div style={styles.card}><div style={styles.label}>Equity</div><strong style={{ fontSize: 20 }}>{money(balanceSheet?.equity)}</strong></div>
          <div style={styles.card}><div style={styles.label}>Liabilities + Equity</div><strong style={{ fontSize: 20 }}>{money(balanceSheet?.liabilities_and_equity)}</strong></div>
        </div>
        <section style={styles.card}>
          <h3 style={{ margin: "0 0 12px" }}>How your business is performing</h3>
          {[
            ["Sales and other income", incomeStatement?.revenue],
            ["Business expenses", incomeStatement?.expenses],
            ["Profit after expenses", incomeStatement?.net_profit],
          ].map(([label, value]) => (
            <div key={label} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "13px 2px", borderBottom: "1px solid #eef2f7", fontWeight: label === "Profit after expenses" ? 850 : 600 }}>
              <span>{label}</span><span>{money(value)}</span>
            </div>
          ))}
          <div style={styles.muted}>Figures are based on transactions posted to the accounting records for the selected period.</div>
        </section>
      </>}

      {activeTab === "accounts" && <section style={styles.card}><h3 style={{ margin: "0 0 12px" }}>Chart of accounts</h3><Table columns={[{ key: "code", label: "Code" }, { key: "name", label: "Account name" }, { key: "account_type", label: "Type" }, { key: "normal_balance", label: "Normal balance" }, { key: "is_active", label: "Status", render: (row) => row.is_active ? "Active" : "Inactive" }, { key: "allow_posting", label: "Posting", render: (row) => row.allow_posting ? "Allowed" : "Disabled" }]} rows={accounts} /></section>}

      {activeTab === "journals" && <section style={styles.card}><h3 style={{ margin: "0 0 12px" }}>Journal entries <span style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>(latest 200)</span></h3><Table columns={[{ key: "entry_number", label: "Entry" }, { key: "entry_date", label: "Date" }, { key: "description", label: "Description" }, { key: "reference", label: "Reference" }, { key: "status", label: "Status", render: (row) => <span style={{ fontWeight: 750, color: row.status === "POSTED" ? "#15803d" : row.status === "REVERSED" ? "#b45309" : "#64748b" }}>{row.status}</span> }, { key: "lines", label: "Lines", render: (row) => row.lines?.length ?? 0 }, { key: "actions", label: "Actions", render: (row) => row.status === "POSTED" ? <button type="button" style={styles.secondary} onClick={() => reverseJournal(row)}>Reverse</button> : "—" }]} rows={journals} /></section>}

      {activeTab === "reports" && reportType === "trial-balance" && <section style={styles.card}><h3 style={{ margin: "0 0 12px" }}>Trial balance</h3><Table columns={[{ key: "account__code", label: "Code" }, { key: "account__name", label: "Account" }, { key: "account__account_type", label: "Type" }, currencyColumn("debits", "Debits"), currencyColumn("credits", "Credits"), currencyColumn("balance", "Net balance")]} rows={trialBalance} /></section>}
      {activeTab === "reports" && reportType === "income-statement" && <section style={styles.card}><h3 style={{ margin: "0 0 16px" }}>Profit &amp; Loss</h3>{[["Revenue", incomeStatement?.revenue], ["Expenses", incomeStatement?.expenses], ["Net profit", incomeStatement?.net_profit]].map(([label, value]) => <div key={label} style={{ display: "flex", justifyContent: "space-between", padding: "13px 2px", borderBottom: "1px solid #eef2f7", fontWeight: label === "Net profit" ? 850 : 600 }}><span>{label}</span><span>{money(value)}</span></div>)}</section>}
      {activeTab === "reports" && reportType === "balance-sheet" && <section style={styles.card}><h3 style={{ margin: "0 0 16px" }}>Business Financial Position as at {endDate}</h3>{[["Assets", balanceSheet?.assets], ["Liabilities", balanceSheet?.liabilities], ["Equity", balanceSheet?.equity], ["Liabilities and equity", balanceSheet?.liabilities_and_equity]].map(([label, value]) => <div key={label} style={{ display: "flex", justifyContent: "space-between", padding: "13px 2px", borderBottom: "1px solid #eef2f7", fontWeight: 700 }}><span>{label}</span><span>{money(value)}</span></div>)}</section>}

      {activeTab === "expenses" && <section style={styles.card}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}><div><h3 style={{ margin: 0 }}>Expense management</h3><div style={styles.muted}>Record business spending, review it and record payments.</div></div><button type="button" style={styles.button} onClick={() => setExpenseFormOpen((open) => !open)}><Plus size={16} /> Add an expense</button></div>
        {expenseFormOpen && <form onSubmit={createExpense} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 11, padding: 14, background: "#f8fafc", borderRadius: 10, marginBottom: 16 }}>
          <div><label style={styles.label}>Category *</label><select required value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })} style={styles.input}><option value="">Select category</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
          <div><label style={styles.label}>Expense date *</label><input required type="date" value={expenseForm.expense_date} onChange={(e) => setExpenseForm({ ...expenseForm, expense_date: e.target.value })} style={styles.input} /></div>
          <div><label style={styles.label}>Due date</label><input type="date" value={expenseForm.due_date} onChange={(e) => setExpenseForm({ ...expenseForm, due_date: e.target.value })} style={styles.input} /></div>
          <div><label style={styles.label}>Payee *</label><input required value={expenseForm.payee} onChange={(e) => setExpenseForm({ ...expenseForm, payee: e.target.value })} style={styles.input} /></div>
          <div><label style={styles.label}>Description *</label><input required value={expenseForm.description} onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })} style={styles.input} /></div>
          <div><label style={styles.label}>Amount (KES) *</label><input required type="number" min="0.01" step="0.01" value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} style={styles.input} /></div>
          <div><label style={styles.label}>Reference</label><input value={expenseForm.reference} onChange={(e) => setExpenseForm({ ...expenseForm, reference: e.target.value })} style={styles.input} /></div>
          <div style={{ display: "flex", alignItems: "end", gap: 8 }}><button type="submit" style={styles.button}>Save draft</button><button type="button" style={styles.secondary} onClick={() => setExpenseFormOpen(false)}>Cancel</button></div>
        </form>}
        <Table columns={[{ key: "expense_date", label: "Date" }, { key: "payee", label: "Payee" }, { key: "description", label: "Description" }, { key: "category", label: "Category" }, currencyColumn("amount", "Amount"), { key: "status", label: "Status" }, { key: "actions", label: "Actions", render: (row) => <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{row.status === "DRAFT" && <button type="button" style={styles.secondary} onClick={() => expenseAction(row, "approve")}>Approve</button>}{row.status === "APPROVED" && <button type="button" style={styles.secondary} onClick={() => expenseAction(row, "pay")}>Pay</button>}{["DRAFT", "APPROVED", "PAID"].includes(row.status) && <button type="button" style={{ ...styles.secondary, color: "#b91c1c" }} onClick={() => expenseAction(row, "void")}>Void</button>}</div> }]} rows={expenses} /></section>}

      {activeTab === "periods" && <section style={styles.card}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12 }}><h3 style={{ margin: 0 }}>Fiscal periods</h3><button type="button" style={styles.button} onClick={() => setPeriodFormOpen((open) => !open)}><Plus size={16} /> New period</button></div>
        {periodFormOpen && <form onSubmit={createPeriod} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10, padding: 14, background: "#f8fafc", borderRadius: 10, marginBottom: 14 }}><div><label style={styles.label}>Period name *</label><input required value={periodForm.name} onChange={(e) => setPeriodForm({ ...periodForm, name: e.target.value })} style={styles.input} /></div><div><label style={styles.label}>Start date *</label><input required type="date" value={periodForm.start_date} onChange={(e) => setPeriodForm({ ...periodForm, start_date: e.target.value })} style={styles.input} /></div><div><label style={styles.label}>End date *</label><input required type="date" value={periodForm.end_date} onChange={(e) => setPeriodForm({ ...periodForm, end_date: e.target.value })} style={styles.input} /></div><div style={{ display: "flex", alignItems: "end", gap: 8 }}><button type="submit" style={styles.button}>Create period</button><button type="button" style={styles.secondary} onClick={() => setPeriodFormOpen(false)}>Cancel</button></div></form>}
        <Table columns={[{ key: "name", label: "Period" }, { key: "start_date", label: "Start" }, { key: "end_date", label: "End" }, { key: "status", label: "Status" }, { key: "actions", label: "Actions", render: (row) => row.status === "OPEN" ? <button type="button" style={styles.secondary} onClick={() => closePeriod(row)}>Close period</button> : "Closed" }]} rows={periods} /></section>}

      {activeTab === "operations" && <AccountingOperations branchId={branchId} />}

      <div style={{ color: "#64748b", fontSize: 12 }}>Financial actions are enforced by the accounting API. Access to records and branches is still controlled by backend permissions.</div>
    </div>
  </AppLayout>;
}
