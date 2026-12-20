export function toDayKey(input) {
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getMonthKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function getMonthLabel(date) {
  const raw = date.toLocaleDateString("es-ES", { month: "long", year: "numeric" });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function getAccountMovements(movementsObj, accountId) {
  if (!movementsObj) return [];
  return Object.entries(movementsObj)
    .map(([id, m]) => ({ id, ...m }))
    .filter((m) => m.accountId === accountId && m.date)
    .sort((a, b) => new Date(a.date) - new Date(b.date));
}

export function getMonthlyIncomeExpense(movements, year, month) {
  let income = 0;
  let expense = 0;
  for (const m of movements) {
    const d = new Date(m.date);
    if (d.getFullYear() === year && d.getMonth() === month) {
      const amt = Number(m.amount) || 0;
      if (m.type === "income") income += amt;
      if (m.type === "expense" || m.type === "transfer_out") expense += amt;
      if (m.type === "transfer_in") income += amt;
    }
  }
  return { income, expense };
}

function deltaForMovement(m) {
  const amt = Number(m.amount) || 0;
  if (m.type === "income" || m.type === "transfer_in") return amt;
  if (m.type === "expense" || m.type === "transfer_out") return -amt;
  return 0;
}

export function computeAccountTimeline(account, movementsObj, monthsCount = 6) {
  const accountId = account.id;
  const initialAmount = Number(account.saldoInicial?.cantidad) || 0;
  const anchorDay = toDayKey(account.saldoInicial?.fecha || new Date().toISOString());
  const movs = getAccountMovements(movementsObj, accountId);

  // Saldo actual: saldo inicial + movimientos desde el día de creación (inclusive)
  let postAnchorDelta = 0;
  let preAnchorDelta = 0;

  for (const m of movs) {
    const day = toDayKey(m.date);
    if (!day) continue;
    if (day >= anchorDay) postAnchorDelta += deltaForMovement(m);
    else preAnchorDelta += deltaForMovement(m);
  }

  const currentBalance = initialAmount + postAnchorDelta;

  // Construir lista de meses: mes actual y (monthsCount - 1) anteriores
  const now = new Date();
  const months = [];
  for (let i = 0; i < monthsCount; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const startOfMonth = new Date(d.getFullYear(), d.getMonth(), 1);
    const endOfMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
    months.push({
      key: getMonthKey(d),
      label: getMonthLabel(d),
      year: d.getFullYear(),
      month: d.getMonth(),
      isCurrent: i === 0,
      startOfMonth,
      endOfMonth,
      income: 0,
      expense: 0,
      startBalance: 0,
      endBalance: 0,
    });
  }

  // Calcular ingresos/gastos de cada mes
  for (const m of movs) {
    const d = new Date(m.date);
    const target = months.find((mo) => mo.year === d.getFullYear() && mo.month === d.getMonth());
    if (!target) continue;
    const amt = Number(m.amount) || 0;
    if (m.type === "income" || m.type === "transfer_in") target.income += amt;
    if (m.type === "expense" || m.type === "transfer_out") target.expense += amt;
  }

  // Propagar saldos desde el mes actual hacia atrás y hacia adelante respecto al ancla
  const currentMonth = months[0];
  currentMonth.endBalance = currentBalance;
  currentMonth.startBalance = currentBalance - (currentMonth.income - currentMonth.expense);

  for (let i = 1; i < months.length; i++) {
    const prev = months[i - 1];
    const curr = months[i];
    curr.endBalance = prev.startBalance;
    curr.startBalance = curr.endBalance - (curr.income - curr.expense);
  }

  // Ajuste de coherencia si el mes inicial tiene movimientos anteriores al ancla
  const currentMonthStats = getMonthlyIncomeExpense(movs, now.getFullYear(), now.getMonth());
  currentMonth.income = currentMonthStats.income;
  currentMonth.expense = currentMonthStats.expense;

  // Categorías del último mes (mes actual)
  const categoriesMap = new Map();
  for (const m of movs) {
    const d = new Date(m.date);
    if (d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth()) continue;
    const cat = (m.category || (m.type === "income" ? "Ingreso" : "Sin categoría")).trim();
    const entry = categoriesMap.get(cat) || { category: cat, income: 0, expense: 0 };
    const amt = Number(m.amount) || 0;
    if (m.type === "income" || m.type === "transfer_in") entry.income += amt;
    if (m.type === "expense" || m.type === "transfer_out") entry.expense += amt;
    categoriesMap.set(cat, entry);
  }

  const categories = [...categoriesMap.values()].sort(
    (a, b) => b.expense + b.income - (a.expense + a.income)
  );

  return {
    currentBalance,
    anchorDay,
    preAnchorDelta,
    months,
    categories,
  };
}