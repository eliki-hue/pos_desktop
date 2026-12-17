import { api } from "./client";

const ROOT = "/api/accounting";

export const accountingApi = {
  getAccounts: (params = {}) => api.get(`${ROOT}/accounts/`, { params }),
  getPeriods: (params = {}) => api.get(`${ROOT}/periods/`, { params }),
  createPeriod: (payload) => api.post(`${ROOT}/periods/`, payload),
  closePeriod: (id) => api.post(`${ROOT}/periods/${id}/close/`),
  getJournals: (params = {}) => api.get(`${ROOT}/journals/`, { params }),
  createJournal: (payload) => api.post(`${ROOT}/journals/`, payload),
  reverseJournal: (id, payload) => api.post(`${ROOT}/journals/${id}/reverse/`, payload),
  getTrialBalance: (params = {}) => api.get(`${ROOT}/reports/trial-balance/`, { params }),
  getIncomeStatement: (params = {}) => api.get(`${ROOT}/reports/income-statement/`, { params }),
  getBalanceSheet: (params = {}) => api.get(`${ROOT}/reports/balance-sheet/`, { params }),
  getGeneralLedger: (params = {}) => api.get(`${ROOT}/reports/general-ledger/`, { params }),
  getExpenses: (params = {}) => api.get(`${ROOT}/expenses/`, { params }),
  createExpense: (payload) => api.post(`${ROOT}/expenses/`, payload),
  approveExpense: (id) => api.post(`${ROOT}/expenses/${id}/approve/`),
  payExpense: (id, payload) => api.post(`${ROOT}/expenses/${id}/pay/`, payload),
  voidExpense: (id, payload) => api.post(`${ROOT}/expenses/${id}/void/`, payload),
  getExpenseCategories: (params = {}) => api.get(`${ROOT}/expense-categories/`, { params }),
  getAccountMappings: (params = {}) => api.get(`${ROOT}/account-mappings/`, { params }),
  getControlReconciliation: (params = {}) => api.get(`${ROOT}/reports/control-account-reconciliation/`, { params }),
};
