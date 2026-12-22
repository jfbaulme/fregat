import type {
  CorrespondenceEntry,
  DepartmentOption,
  EstablishmentOption,
  FieldAction,
  FieldRule,
  ParsedDataset,
  ProcessedDataset,
  ProcessingOptions,
  RowFilterMeta,
  SchoolYearOption,
  StatutCount,
} from '../types/fregata';
import { normalizeFieldName } from '../data/defaultFieldRules';

/**
 * Fast deterministic 64-bit-ish non-reversible hash (dual FNV-1a) for synchronous
 * high-throughput anonymization of 20 000+ rows without blocking the UI thread.
 */
function saltedHashToken(value: string, salt: string): string {
  const input = `${salt}::${value.toUpperCase()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h1 >>> 16) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `ANON_${part1}${part2}`.slice(0, 17).toUpperCase();
}

function getFieldPrefix(fieldName: string): string {
  const norm = normalizeFieldName(fieldName);
  if (norm.startsWith('resp.lég1')) {
    if (norm.includes('nom naiss')) return 'RL1_NN';
    if (norm.includes('prénom')) return 'RL1_PRE';
    return 'RL1_NOM';
  }
  if (norm.startsWith('resp.lég2')) {
    if (norm.includes('nom naiss')) return 'RL2_NN';
    if (norm.includes('prénom')) return 'RL2_PRE';
    return 'RL2_NOM';
  }
  if (norm.includes('nom naiss')) return 'APP_NN';
  if (norm.includes('prénoms')) return 'APP_PRS';
  if (norm.includes('prénom')) return 'APP_PRE';
  return 'APP_NOM';
}

function normalizePersonKey(val: string): string {
  return val.trim().replace(/\s+/g, ' ').toUpperCase();
}

function compareStrings(a: string, b: string): number {
  return a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' });
}

export function processDataset(
  dataset: ParsedDataset,
  rules: FieldRule[],
  options: ProcessingOptions,
  sessionSalt: string
): ProcessedDataset {
  const start = performance.now();

  // Build rule lookup (exact first, normalized fallback)
  const exactRules = new Map<string, FieldAction>();
  const normRules = new Map<string, FieldAction>();
  const matchedNormRules = new Set<string>();

  for (const r of rules) {
    exactRules.set(r.field, r.action);
    normRules.set(normalizeFieldName(r.field), r.action);
  }

  const inputActions: FieldAction[] = [];
  const unmatchedInputHeaders: string[] = [];
  const outputHeaders: string[] = [];
  const outputSourceIndices: number[] = [];
  const outputColumnActions: FieldAction[] = [];
  const anonymizedOutputIndices: number[] = [];

  let keptCount = 0;
  let anonymizedCount = 0;
  let deletedCount = 0;

  if (options.addAnonymousIdColumn) {
    outputHeaders.push('ID_ANONYME');
  }

  for (let c = 0; c < dataset.headers.length; c++) {
    const h = dataset.headers[c];
    const norm = normalizeFieldName(h);
    let action: FieldAction | undefined = exactRules.get(h);
    if (action === undefined) {
      action = normRules.get(norm);
    }
    if (action === undefined) {
      // Unknown columns are kept by default so nothing is lost silently
      unmatchedInputHeaders.push(h);
      action = 'Garder';
    } else {
      matchedNormRules.add(norm);
    }

    inputActions.push(action);

    if (action === 'Supprimer') {
      deletedCount++;
    } else {
      if (action === 'Garder') keptCount++;
      else anonymizedCount++;

      const outIdx = outputHeaders.length;
      outputHeaders.push(h);
      outputSourceIndices.push(c);
      outputColumnActions.push(action);
      if (action === 'Anonymiser') {
        anonymizedOutputIndices.push(outIdx);
      }
    }
  }

  const missingRuleHeaders: string[] = [];
  for (const r of rules) {
    const norm = normalizeFieldName(r.field);
    if (!matchedNormRules.has(norm)) {
      // Année scolaire is optional (absent in v1 Fregata exports)
      if (norm === 'année scolaire') continue;
      missingRuleHeaders.push(r.field);
    }
  }

  // Build deterministic sort order over source row indices BEFORE assigning sequential pseudonyms
  const rowCount = dataset.rows.length;
  const order = new Array<number>(rowCount);
  for (let i = 0; i < rowCount; i++) order[i] = i;

  const { anneeScolaire, deptCode, rne, etabOp, statut } = dataset.colIndex;
  const dir = options.sortDirection === 'desc' ? -1 : 1;

  if (options.sortPreset !== 'none') {
    order.sort((idxA, idxB) => {
      const a = dataset.rows[idxA];
      const b = dataset.rows[idxB];
      let cmp = 0;

      if (options.sortPreset === 'year-dept-rne-statut') {
        if (anneeScolaire >= 0) cmp = compareStrings(a[anneeScolaire] || '', b[anneeScolaire] || '');
        if (cmp === 0 && deptCode >= 0) cmp = compareStrings(a[deptCode] || '', b[deptCode] || '');
        if (cmp === 0 && rne >= 0) cmp = compareStrings(a[rne] || '', b[rne] || '');
        if (cmp === 0 && statut >= 0) cmp = compareStrings(a[statut] || '', b[statut] || '');
      } else if (options.sortPreset === 'dept-rne-year-statut') {
        if (deptCode >= 0) cmp = compareStrings(a[deptCode] || '', b[deptCode] || '');
        if (cmp === 0 && rne >= 0) cmp = compareStrings(a[rne] || '', b[rne] || '');
        if (cmp === 0 && anneeScolaire >= 0) cmp = compareStrings(a[anneeScolaire] || '', b[anneeScolaire] || '');
        if (cmp === 0 && statut >= 0) cmp = compareStrings(a[statut] || '', b[statut] || '');
      } else if (options.sortPreset === 'dept-rne-statut') {
        if (deptCode >= 0) cmp = compareStrings(a[deptCode] || '', b[deptCode] || '');
        if (cmp === 0 && rne >= 0) cmp = compareStrings(a[rne] || '', b[rne] || '');
        if (cmp === 0 && statut >= 0) cmp = compareStrings(a[statut] || '', b[statut] || '');
      } else if (options.sortPreset === 'dept-op-statut') {
        if (deptCode >= 0) cmp = compareStrings(a[deptCode] || '', b[deptCode] || '');
        if (cmp === 0 && etabOp >= 0) cmp = compareStrings(a[etabOp] || '', b[etabOp] || '');
        if (cmp === 0 && statut >= 0) cmp = compareStrings(a[statut] || '', b[statut] || '');
      } else if (options.sortPreset === 'rne-statut') {
        if (rne >= 0) cmp = compareStrings(a[rne] || '', b[rne] || '');
        if (cmp === 0 && statut >= 0) cmp = compareStrings(a[statut] || '', b[statut] || '');
      } else if (options.sortPreset === 'statut-dept-rne') {
        if (statut >= 0) cmp = compareStrings(a[statut] || '', b[statut] || '');
        if (cmp === 0 && deptCode >= 0) cmp = compareStrings(a[deptCode] || '', b[deptCode] || '');
        if (cmp === 0 && rne >= 0) cmp = compareStrings(a[rne] || '', b[rne] || '');
      }

      if (cmp !== 0) return cmp * dir;
      return idxA - idxB;
    });
  }

  const valueToToken = new Map<string, string>();
  const prefixCounters = new Map<string, number>();
  const correspondence: CorrespondenceEntry[] = [];

  const getToken = (raw: string, fieldName: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';

    if (options.anonymizationMode === 'masque') {
      return 'ANONYME';
    }
    if (options.anonymizationMode === 'hash') {
      return saltedHashToken(trimmed, sessionSalt);
    }

    const prefix = getFieldPrefix(fieldName);
    const groupKey = prefix.endsWith('_NN')
      ? `${prefix.slice(0, -3)}_NOM`
      : prefix.endsWith('_PRS')
        ? `${prefix.slice(0, -4)}_PRE`
        : prefix;
    const lookupKey = `${groupKey}::${normalizePersonKey(trimmed)}`;

    const existing = valueToToken.get(lookupKey);
    if (existing) return existing;

    const next = (prefixCounters.get(groupKey) ?? 0) + 1;
    prefixCounters.set(groupKey, next);
    const token = `${groupKey}_${String(next).padStart(5, '0')}`;
    valueToToken.set(lookupKey, token);
    correspondence.push({
      token,
      originalValue: trimmed,
      field: groupKey,
    });
    return token;
  };

  const outRows = new Array<string[]>(rowCount);
  const rowMeta = new Array<RowFilterMeta>(rowCount);
  const { deptLib } = dataset.colIndex;
  const colOffset = options.addAnonymousIdColumn ? 1 : 0;
  const outColCount = outputHeaders.length;
  const srcCount = outputSourceIndices.length;

  for (let i = 0; i < rowCount; i++) {
    const srcRow = dataset.rows[order[i]];
    const outRow = new Array<string>(outColCount);

    if (options.addAnonymousIdColumn) {
      outRow[0] = `USG_${String(i + 1).padStart(5, '0')}`;
    }

    for (let j = 0; j < srcCount; j++) {
      const srcIdx = outputSourceIndices[j];
      const raw = srcRow[srcIdx] ?? '';
      if (outputColumnActions[j] === 'Anonymiser') {
        outRow[j + colOffset] = getToken(raw, outputHeaders[j + colOffset]);
      } else {
        outRow[j + colOffset] = raw;
      }
    }

    outRows[i] = outRow;
    rowMeta[i] = {
      anneeScolaire: anneeScolaire >= 0 ? (srcRow[anneeScolaire] || '').trim() || 'Non renseignée' : '',
      deptCode: deptCode >= 0 ? (srcRow[deptCode] || '').trim() : '',
      deptLib: deptLib >= 0 ? (srcRow[deptLib] || '').trim() : '',
      rne: rne >= 0 ? (srcRow[rne] || '').trim() : '',
      etabOp: etabOp >= 0 ? (srcRow[etabOp] || '').trim() : '',
      statut: statut >= 0 ? (srcRow[statut] || '').trim() || 'Non renseigné' : 'Non renseigné',
    };
  }

  return {
    outputHeaders,
    anonymizedOutputIndices,
    sourceRowIndices: order,
    rows: outRows,
    rowMeta,
    hasSchoolYear: dataset.hasSchoolYear,
    correspondence,
    processDurationMs: Math.round(performance.now() - start),
    keptCount,
    anonymizedCount,
    deletedCount,
    unmatchedInputHeaders,
    missingRuleHeaders,
  };
}

/**
 * Compute cascading options:
 *  - schoolYears (if present)
 *  - departments (filtered by selectedYear)
 *  - establishments (filtered by selectedYear + selectedDept, sorted strictly by UAI code RNE)
 *  - byStatut headcounts for the exact active selection
 */
export function computeEffectifs(
  rowMeta: RowFilterMeta[],
  selectedYear: string,
  selectedDept: string,
  selectedRne: string,
  selectedStatut: string
): {
  schoolYears: SchoolYearOption[];
  departments: DepartmentOption[];
  establishments: EstablishmentOption[];
  allEstablishments: EstablishmentOption[];
  statutOptions: StatutCount[];
  allStatuts: string[];
  filteredTotal: number;
  byStatut: StatutCount[];
} {
  const yearMap = new Map<
    string,
    { year: string; count: number; depts: Set<string>; etabs: Set<string>; byStatut: Record<string, number> }
  >();
  const deptMap = new Map<string, { code: string; libelle: string; count: number; etabs: Set<string> }>();
  const etabMap = new Map<string, EstablishmentOption>();
  const allEtabMap = new Map<string, EstablishmentOption>();
  const statutSet = new Set<string>();
  const scopedStatutOptionsMap = new Map<string, number>();

  for (let i = 0; i < rowMeta.length; i++) {
    const m = rowMeta[i];
    const yKey = m.anneeScolaire || '';
    const dKey = m.deptCode || 'NC';
    const rKey = m.rne || m.etabOp || 'NC';

    statutSet.add(m.statut);

    let ae = allEtabMap.get(rKey);
    if (!ae) {
      ae = {
        rne: m.rne || 'NC',
        nom: m.etabOp || 'Non renseigné',
        deptCode: m.deptCode || 'NC',
        deptLib: m.deptLib || 'Non renseigné',
        count: 0,
        byStatut: {},
      };
      allEtabMap.set(rKey, ae);
    }
    ae.count++;
    ae.byStatut[m.statut] = (ae.byStatut[m.statut] || 0) + 1;

    // Collect available Statut options for the active Year/Dept/RNE scope (before Statut filter)
    if (
      (!selectedYear || yKey === selectedYear) &&
      (!selectedDept || dKey === selectedDept) &&
      (!selectedRne || rKey === selectedRne)
    ) {
      scopedStatutOptionsMap.set(
        m.statut,
        (scopedStatutOptionsMap.get(m.statut) || 0) + 1
      );
    }

    // Apply Statut filter to the school-year, department & establishment breakdowns
    if (selectedStatut && m.statut !== selectedStatut) continue;

    if (yKey) {
      let y = yearMap.get(yKey);
      if (!y) {
        y = { year: yKey, count: 0, depts: new Set(), etabs: new Set(), byStatut: {} };
        yearMap.set(yKey, y);
      }
      y.count++;
      y.depts.add(dKey);
      y.etabs.add(rKey);
      y.byStatut[m.statut] = (y.byStatut[m.statut] || 0) + 1;
    }

    // Filter departments & establishments by selected school year
    if (selectedYear && yKey !== selectedYear) continue;

    let d = deptMap.get(dKey);
    if (!d) {
      d = {
        code: m.deptCode || 'NC',
        libelle: m.deptLib || 'Non renseigné',
        count: 0,
        etabs: new Set<string>(),
      };
      deptMap.set(dKey, d);
    }
    d.count++;
    d.etabs.add(rKey);

    let e = etabMap.get(rKey);
    if (!e) {
      e = {
        rne: m.rne || 'NC',
        nom: m.etabOp || 'Non renseigné',
        deptCode: m.deptCode || 'NC',
        deptLib: m.deptLib || 'Non renseigné',
        count: 0,
        byStatut: {},
      };
      etabMap.set(rKey, e);
    }
    e.count++;
    e.byStatut[m.statut] = (e.byStatut[m.statut] || 0) + 1;
  }

  const schoolYears: SchoolYearOption[] = [...yearMap.values()]
    .map((y) => ({
      year: y.year,
      count: y.count,
      deptCount: y.depts.size,
      etabCount: y.etabs.size,
      byStatut: y.byStatut,
    }))
    .sort((a, b) => compareStrings(a.year, b.year));

  const departments: DepartmentOption[] = [...deptMap.values()]
    .map((d) => ({
      code: d.code,
      libelle: d.libelle,
      count: d.count,
      etabCount: d.etabs.size,
    }))
    .sort((a, b) => compareStrings(a.code, b.code));

  const allEstablishments: EstablishmentOption[] = [...allEtabMap.values()].sort((a, b) =>
    compareStrings(a.rne, b.rne)
  );

  const yearScopedEstablishments: EstablishmentOption[] = [...etabMap.values()].sort((a, b) =>
    compareStrings(a.rne, b.rne)
  );

  // Establishments linked to selected year, department (and statut), sorted strictly by UAI code RNE
  const establishments = selectedDept
    ? yearScopedEstablishments.filter((e) => e.deptCode === selectedDept)
    : yearScopedEstablishments;

  const allStatuts = [...statutSet].sort((a, b) => compareStrings(a, b));

  const scopedTotal = [...scopedStatutOptionsMap.values()].reduce((s, n) => s + n, 0);
  const statutOptions: StatutCount[] = [...scopedStatutOptionsMap.entries()]
    .map(([statut, count]) => ({
      statut,
      count,
      ratio: scopedTotal > 0 ? count / scopedTotal : 0,
    }))
    .sort((a, b) => compareStrings(a.statut, b.statut));

  // Count by Statut for the active selection
  const counts = new Map<string, number>();
  let filteredTotal = 0;

  for (let i = 0; i < rowMeta.length; i++) {
    const m = rowMeta[i];
    const yKey = m.anneeScolaire || '';
    const dKey = m.deptCode || 'NC';
    const rKey = m.rne || m.etabOp || 'NC';
    if (selectedYear && yKey !== selectedYear) continue;
    if (selectedDept && dKey !== selectedDept) continue;
    if (selectedRne && rKey !== selectedRne) continue;
    if (selectedStatut && m.statut !== selectedStatut) continue;
    filteredTotal++;
    counts.set(m.statut, (counts.get(m.statut) || 0) + 1);
  }

  const byStatut: StatutCount[] = [...counts.entries()]
    .map(([statut, count]) => ({
      statut,
      count,
      ratio: filteredTotal > 0 ? count / filteredTotal : 0,
    }))
    .sort((a, b) => b.count - a.count || compareStrings(a.statut, b.statut));

  return {
    schoolYears,
    departments,
    establishments,
    allEstablishments,
    statutOptions,
    allStatuts,
    filteredTotal,
    byStatut,
  };
}
