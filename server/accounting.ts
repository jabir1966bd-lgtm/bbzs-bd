import type { DbInstance } from './db.ts';

export function parseAmountToPoisha(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error('Amount must be a positive number');
    }
    const fixed = value.toFixed(2);
    return Math.round(Number(fixed) * 100);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
      throw new Error('Invalid monetary amount format (up to 2 decimals allowed)');
    }
    const [wholeStr, fracStr = ''] = trimmed.split('.');
    const whole = Number(wholeStr);
    const frac = Number(fracStr.padEnd(2, '0'));
    const poisha = whole * 100 + frac;
    if (!Number.isSafeInteger(poisha) || poisha <= 0) {
      throw new Error('Amount must be greater than zero');
    }
    return poisha;
  }
  throw new Error('Amount is required');
}

export interface FundSummary {
  totalApprovedIncomePoisha: number;
  totalApprovedExpensePoisha: number;
  netOperatingBalancePoisha: number;
  totalOpeningBankBalancePoisha: number;
  totalAvailableFundPoisha: number;
  totalBankBalancePoisha: number;
  cashInHandPoisha: number;
  pendingCount: number;
  pendingIncomePoisha: number;
  pendingExpensePoisha: number;
}

export interface BankBalanceRow {
  id: number;
  account_code: string;
  bank_name: string;
  branch_name: string;
  account_holder: string;
  account_number: string;
  opening_balance_poisha: number;
  current_balance_poisha: number;
  status: string;
  created_at: string;
}

interface ApprovedTxRow {
  id: number;
  tx_type: string;
  entry_kind: string;
  amount_poisha: number;
  bank_account_id: number | null;
  target_bank_account_id: number | null;
  reversed_transaction_id: number | null;
}

export function calculateFundSummary(db: DbInstance): FundSummary {
  const approvedRows = db
    .prepare(
      `SELECT id, tx_type, entry_kind, amount_poisha, bank_account_id, target_bank_account_id, reversed_transaction_id
       FROM transactions
       WHERE status = 'approved'`
    )
    .all() as unknown as ApprovedTxRow[];

  const byId = new Map<number, ApprovedTxRow>();
  for (const row of approvedRows) {
    byId.set(row.id, row);
  }

  let incomePoisha = 0;
  let expensePoisha = 0;

  for (const row of approvedRows) {
    if (row.entry_kind === 'income') {
      incomePoisha += row.amount_poisha;
    } else if (row.entry_kind === 'expense') {
      expensePoisha += row.amount_poisha;
    } else if (row.entry_kind === 'reversal' && row.reversed_transaction_id) {
      const orig = byId.get(row.reversed_transaction_id);
      if (orig?.entry_kind === 'income') {
        incomePoisha -= row.amount_poisha;
      } else if (orig?.entry_kind === 'expense') {
        expensePoisha -= row.amount_poisha;
      }
    }
    // Note: entry_kind === 'transfer' (bank_deposit, bank_withdrawal, bank_transfer) never affects income or expense!
  }

  const bankBalances = calculateBankBalances(db, approvedRows, byId);
  const totalOpeningBankBalancePoisha = bankBalances.reduce(
    (sum, b) => sum + b.opening_balance_poisha,
    0
  );
  const totalBankBalancePoisha = bankBalances.reduce(
    (sum, b) => sum + b.current_balance_poisha,
    0
  );

  const netOperatingBalancePoisha = incomePoisha - expensePoisha;
  const totalAvailableFundPoisha = totalOpeningBankBalancePoisha + netOperatingBalancePoisha;
  const cashInHandPoisha = totalAvailableFundPoisha - totalBankBalancePoisha;

  const pendingAgg = db
    .prepare(
      `SELECT
        COUNT(*) AS cnt,
        COALESCE(SUM(CASE WHEN entry_kind = 'income' THEN amount_poisha ELSE 0 END), 0) AS pending_inc,
        COALESCE(SUM(CASE WHEN entry_kind = 'expense' THEN amount_poisha ELSE 0 END), 0) AS pending_exp
       FROM transactions WHERE status = 'pending'`
    )
    .get() as { cnt: number; pending_inc: number; pending_exp: number };

  return {
    totalApprovedIncomePoisha: incomePoisha,
    totalApprovedExpensePoisha: expensePoisha,
    netOperatingBalancePoisha,
    totalOpeningBankBalancePoisha,
    totalAvailableFundPoisha,
    totalBankBalancePoisha,
    cashInHandPoisha,
    pendingCount: pendingAgg.cnt,
    pendingIncomePoisha: pendingAgg.pending_inc,
    pendingExpensePoisha: pendingAgg.pending_exp,
  };
}

export function calculateBankBalances(
  db: DbInstance,
  preloadedApproved?: ApprovedTxRow[],
  preloadedMap?: Map<number, ApprovedTxRow>
): BankBalanceRow[] {
  const banks = db
    .prepare(
      `SELECT id, account_code, bank_name, branch_name, account_holder, account_number, opening_balance_poisha, status, created_at
       FROM bank_accounts ORDER BY id ASC`
    )
    .all() as unknown as Array<Omit<BankBalanceRow, 'current_balance_poisha'>>;

  const approvedRows =
    preloadedApproved ||
    (db
      .prepare(
        `SELECT id, tx_type, entry_kind, amount_poisha, bank_account_id, target_bank_account_id, reversed_transaction_id
         FROM transactions WHERE status = 'approved'`
      )
      .all() as unknown as ApprovedTxRow[]);

  const byId = preloadedMap || new Map<number, ApprovedTxRow>(approvedRows.map((r) => [r.id, r]));
  const deltaByBank = new Map<number, number>();

  const addDelta = (bankId: number | null, delta: number) => {
    if (!bankId) return;
    deltaByBank.set(bankId, (deltaByBank.get(bankId) || 0) + delta);
  };

  const applyEffect = (tx: ApprovedTxRow, sign: 1 | -1) => {
    if (tx.entry_kind === 'income' || tx.tx_type === 'bank_deposit') {
      addDelta(tx.bank_account_id, sign * tx.amount_poisha);
    } else if (tx.entry_kind === 'expense' || tx.tx_type === 'bank_withdrawal') {
      addDelta(tx.bank_account_id, -sign * tx.amount_poisha);
    } else if (tx.tx_type === 'bank_transfer') {
      addDelta(tx.bank_account_id, -sign * tx.amount_poisha);
      addDelta(tx.target_bank_account_id, sign * tx.amount_poisha);
    }
  };

  for (const row of approvedRows) {
    if (row.entry_kind === 'reversal' && row.reversed_transaction_id) {
      const orig = byId.get(row.reversed_transaction_id);
      if (orig) {
        applyEffect({ ...orig, amount_poisha: row.amount_poisha }, -1);
      }
    } else {
      applyEffect(row, 1);
    }
  }

  return banks.map((b) => ({
    ...b,
    current_balance_poisha: b.opening_balance_poisha + (deltaByBank.get(b.id) || 0),
  }));
}

export function canApproveTransaction(
  submittedByMemberId: number,
  approverMemberId: number,
  allowSelfApproval: boolean
): boolean {
  if (!allowSelfApproval && submittedByMemberId === approverMemberId) {
    return false;
  }
  return true;
}
