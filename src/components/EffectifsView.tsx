import { useMemo, useState } from 'react';
import { Download, RotateCcw, Search } from 'lucide-react';
import type { ProcessedDataset } from '../types/fregata';
import { computeEffectifs } from '../utils/anonymizer';

interface EffectifsViewProps {
  processed: ProcessedDataset;
  selectedYear: string;
  selectedDept: string;
  selectedRne: string;
  selectedStatut: string;
  onYearChange: (year: string) => void;
  onDeptChange: (deptCode: string) => void;
  onRneChange: (rne: string) => void;
  onStatutChange: (statut: string) => void;
  onOpenExport: (filteredOnly: boolean) => void;
}

const STATUT_BAR_COLORS = [
  '#000091', // Bleu France
  '#6a6af4', // Bleu France light
  '#18753c', // Succès
  '#b34000', // Avertissement
  '#6e445a', // Prune DSFR
  '#0078f3', // Info
];

export function EffectifsView({
  processed,
  selectedYear,
  selectedDept,
  selectedRne,
  selectedStatut,
  onYearChange,
  onDeptChange,
  onRneChange,
  onStatutChange,
  onOpenExport,
}: EffectifsViewProps) {
  const [etabSearch, setEtabSearch] = useState('');

  const stats = useMemo(
    () =>
      computeEffectifs(
        processed.rowMeta,
        selectedYear,
        selectedDept,
        selectedRne,
        selectedStatut
      ),
    [processed.rowMeta, selectedYear, selectedDept, selectedRne, selectedStatut]
  );

  const hasSchoolYear = processed.hasSchoolYear && stats.schoolYears.length > 0;
  const totalGlobal = processed.rowMeta.length;
  const selectedDeptObj = stats.departments.find((d) => d.code === selectedDept);
  const selectedEtabObj = stats.allEstablishments.find((e) => e.rne === selectedRne);

  const visibleEstablishments = useMemo(() => {
    const q = etabSearch.trim().toLowerCase();
    if (!q) return stats.establishments;
    return stats.establishments.filter(
      (e) =>
        e.rne.toLowerCase().includes(q) ||
        e.nom.toLowerCase().includes(q) ||
        e.deptCode.toLowerCase().includes(q) ||
        e.deptLib.toLowerCase().includes(q)
    );
  }, [stats.establishments, etabSearch]);

  const handleReset = () => {
    onYearChange('');
    onDeptChange('');
    onRneChange('');
    onStatutChange('');
    setEtabSearch('');
  };

  const scopeParts: string[] = [];
  if (selectedYear) scopeParts.push(`Année ${selectedYear}`);
  if (selectedDeptObj) {
    scopeParts.push(`Dép. ${selectedDeptObj.code} — ${selectedDeptObj.libelle}`);
  }
  if (selectedEtabObj) {
    scopeParts.push(`${selectedEtabObj.nom} (${selectedEtabObj.rne})`);
  }
  if (selectedStatut) {
    scopeParts.push(`Statut : ${selectedStatut}`);
  }

  const activeScopeTitle =
    scopeParts.length > 0
      ? scopeParts.join(' · ')
      : 'Ensemble des années et établissements (total)';

  const activeScopeSubtitle = selectedEtabObj
    ? `Département ${selectedEtabObj.deptCode} — ${selectedEtabObj.deptLib}`
    : hasSchoolYear && !selectedYear
      ? `${stats.schoolYears.length} année(s) · ${stats.departments.length} département(s) · ${stats.establishments.length} établissement(s)`
      : `${stats.departments.length} département(s) · ${stats.establishments.length} établissement(s) classés par code RNE`;

  const sharePercent =
    totalGlobal > 0 ? ((stats.filteredTotal / totalGlobal) * 100).toFixed(1).replace('.', ',') : '0,0';

  const hasAnyFilter = Boolean(selectedYear || selectedDept || selectedRne || selectedStatut);

  return (
    <div className="space-y-8">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-gris-850 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-gris-50 sm:text-3xl">
            Effectifs par année, établissement et statut
          </h1>
          <p className="mt-1.5 text-sm text-gris-425">
            {hasSchoolYear
              ? 'Filtrez par année scolaire, département puis établissement (classé par UAI code RNE), ou laissez vide pour afficher le total.'
              : 'Sélectionnez un département puis un établissement (classé par UAI code RNE), ou laissez les listes vides pour consulter le total global.'}
          </p>
        </div>

        {hasAnyFilter && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenExport(true)}
              className="inline-flex h-10 items-center gap-2 border border-bleu-france bg-white px-4 text-sm font-medium text-bleu-france hover:bg-bleu-france-975 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Exporter cette sélection</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-10 items-center gap-1.5 border border-gris-850 bg-white px-4 text-sm font-medium text-gris-200 hover:bg-gris-950 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Tout afficher</span>
            </button>
          </div>
        )}
      </div>

      {/* Cascading linked dropdown filters */}
      <section
        aria-label="Filtres année scolaire, département, établissement et statut"
        className="border border-gris-850 bg-white p-6"
      >
        <div
          className={`grid grid-cols-1 gap-5 ${
            hasSchoolYear ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'
          }`}
        >
          {hasSchoolYear && (
            <div>
              <label
                htmlFor="filter-year"
                className="block text-sm font-semibold text-gris-50 mb-1.5"
              >
                1. Année scolaire
              </label>
              <select
                id="filter-year"
                value={selectedYear}
                onChange={(e) => {
                  onYearChange(e.target.value);
                  onDeptChange('');
                  onRneChange('');
                }}
                className="dsfr-select h-11 w-full px-3 text-sm text-gris-50"
              >
                <option value="">
                  Toutes les années ({stats.schoolYears.reduce((s, y) => s + y.count, 0).toLocaleString('fr-FR')})
                </option>
                {stats.schoolYears.map((y) => (
                  <option key={y.year} value={y.year}>
                    {y.year} ({y.count.toLocaleString('fr-FR')} · {y.etabCount} étab.)
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-gris-425">
                Laissez vide pour cumuler toutes les années.
              </p>
            </div>
          )}

          <div>
            <label
              htmlFor="filter-dept"
              className="block text-sm font-semibold text-gris-50 mb-1.5"
            >
              {hasSchoolYear ? '2.' : '1.'} Département (UAI)
            </label>
            <select
              id="filter-dept"
              value={selectedDept}
              onChange={(e) => {
                onDeptChange(e.target.value);
                onRneChange('');
              }}
              className="dsfr-select h-11 w-full px-3 text-sm text-gris-50"
            >
              <option value="">
                Tous les départements ({stats.departments.reduce((s, d) => s + d.count, 0).toLocaleString('fr-FR')})
              </option>
              {stats.departments.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.code} — {d.libelle} ({d.count.toLocaleString('fr-FR')})
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-gris-425">
              {hasSchoolYear
                ? 'Lié à l’année et au statut choisis.'
                : 'Laissez vide pour tout cumuler.'}
            </p>
          </div>

          <div>
            <label
              htmlFor="filter-etab"
              className="block text-sm font-semibold text-gris-50 mb-1.5"
            >
              {hasSchoolYear ? '3.' : '2.'} Établissement (RNE)
            </label>
            <select
              id="filter-etab"
              value={selectedRne}
              onChange={(e) => onRneChange(e.target.value)}
              className="dsfr-select h-11 w-full px-3 text-sm text-gris-50"
            >
              <option value="">
                {selectedDept
                  ? `Tous du ${selectedDept} (${stats.establishments.length})`
                  : `Tous les établissements (${stats.establishments.length})`}
              </option>
              {stats.establishments.map((e) => (
                <option key={e.rne} value={e.rne}>
                  {e.rne} — {e.nom} ({e.count.toLocaleString('fr-FR')})
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-gris-425">
              UAI opérationnelle classée par RNE.
            </p>
          </div>

          <div>
            <label
              htmlFor="filter-statut"
              className="block text-sm font-semibold text-gris-50 mb-1.5"
            >
              {hasSchoolYear ? '4.' : '3.'} Statut
            </label>
            <select
              id="filter-statut"
              value={selectedStatut}
              onChange={(e) => onStatutChange(e.target.value)}
              className="dsfr-select h-11 w-full px-3 text-sm text-gris-50"
            >
              <option value="">
                Tous les statuts ({stats.statutOptions.reduce((s, o) => s + o.count, 0).toLocaleString('fr-FR')})
              </option>
              {stats.statutOptions.map((o) => (
                <option key={o.statut} value={o.statut}>
                  {o.statut} ({o.count.toLocaleString('fr-FR')})
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-gris-425">
              Laissez vide pour afficher tous les statuts.
            </p>
          </div>
        </div>
      </section>

      {/* Active scope summary + KPI strip */}
      <section className="border border-gris-850 bg-white">
        <div className="border-b border-gris-900 bg-bleu-france-975 px-6 py-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-bleu-france uppercase tracking-wide">
              Périmètre affiché
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-gris-50">{activeScopeTitle}</h2>
          </div>
          <span className="text-xs text-gris-425 tabular-nums">{activeScopeSubtitle}</span>
        </div>

        <div className="grid grid-cols-2 divide-y sm:grid-cols-4 sm:divide-y-0 sm:divide-x divide-gris-900">
          <div className="px-6 py-5">
            <p className="text-xs text-gris-425">Total usagers sélectionnés</p>
            <p className="mt-1 text-3xl font-bold text-bleu-france font-mono tabular-nums">
              {stats.filteredTotal.toLocaleString('fr-FR')}
            </p>
          </div>
          <div className="px-6 py-5">
            <p className="text-xs text-gris-425">Part du fichier total</p>
            <p className="mt-1 text-3xl font-bold text-gris-50 font-mono tabular-nums">
              {sharePercent} %
            </p>
          </div>
          <div className="px-6 py-5">
            <p className="text-xs text-gris-425">Statuts représentés</p>
            <p className="mt-1 text-3xl font-bold text-gris-50 font-mono tabular-nums">
              {stats.byStatut.length}
            </p>
          </div>
          <div className="px-6 py-5">
            <p className="text-xs text-gris-425">Établissements concernés</p>
            <p className="mt-1 text-3xl font-bold text-gris-50 font-mono tabular-nums">
              {selectedRne ? 1 : stats.establishments.length}
            </p>
          </div>
        </div>
      </section>

      {/* Distribution by Statut */}
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        <div className="lg:col-span-6 border border-gris-850 bg-white p-6">
          <h3 className="text-base font-bold text-gris-50">Répartition par statut</h3>
          <p className="mt-0.5 text-xs text-gris-425">
            Effectifs calculés sur le champ <code className="font-mono">Statut</code>
          </p>

          <div className="mt-6 space-y-5">
            {stats.byStatut.map((item, idx) => {
              const pct = item.ratio * 100;
              const color = STATUT_BAR_COLORS[idx % STATUT_BAR_COLORS.length];
              return (
                <div key={item.statut}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-semibold text-gris-50">{item.statut}</span>
                    <span className="font-mono text-xs text-gris-200 tabular-nums">
                      <strong className="text-sm text-gris-50">
                        {item.count.toLocaleString('fr-FR')}
                      </strong>{' '}
                      ({pct.toFixed(1).replace('.', ',')} %)
                    </span>
                  </div>
                  <div className="mt-2 h-3 w-full bg-gris-925">
                    <div
                      className="h-full transition-all duration-200"
                      style={{
                        width: `${Math.max(pct, pct > 0 ? 1.5 : 0)}%`,
                        backgroundColor: color,
                      }}
                      aria-hidden="true"
                    />
                  </div>
                </div>
              );
            })}

            {stats.byStatut.length === 0 && (
              <p className="text-sm text-gris-425">Aucun usager trouvé pour ce filtre.</p>
            )}
          </div>
        </div>

        <div className="lg:col-span-6 overflow-x-auto border border-gris-850 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b-2 border-gris-50 bg-gris-950 text-xs font-semibold text-gris-200">
                <th className="px-5 py-3">Statut</th>
                <th className="px-5 py-3 text-right">Effectif</th>
                <th className="px-5 py-3 text-right">Part</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gris-900">
              {stats.byStatut.map((item) => {
                const isSelected = selectedStatut === item.statut;
                return (
                  <tr
                    key={item.statut}
                    onClick={() =>
                      onStatutChange(isSelected ? '' : item.statut)
                    }
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-bleu-france-975 font-semibold'
                        : 'hover:bg-gris-950'
                    }`}
                    title="Cliquer pour filtrer sur ce statut"
                  >
                    <td className="px-5 py-3 font-medium text-gris-50">{item.statut}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-gris-50">
                      {item.count.toLocaleString('fr-FR')}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-gris-425">
                      {(item.ratio * 100).toFixed(1).replace('.', ',')} %
                    </td>
                  </tr>
                );
              })}
              <tr className="border-t-2 border-gris-850 bg-gris-950 font-bold">
                <td className="px-5 py-3 text-gris-50">Total</td>
                <td className="px-5 py-3 text-right font-mono tabular-nums text-bleu-france">
                  {stats.filteredTotal.toLocaleString('fr-FR')}
                </td>
                <td className="px-5 py-3 text-right font-mono tabular-nums text-gris-50">
                  100,0 %
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Breakdown by School Year (when present in the imported CSV) */}
      {hasSchoolYear && (
        <section className="space-y-4">
          <div>
            <h3 className="text-lg font-bold text-gris-50">
              Répartition par année scolaire
            </h3>
            <p className="text-xs text-gris-425">
              Cliquez sur une ligne pour filtrer les listes et les effectifs sur cette année.
            </p>
          </div>

          <div className="overflow-x-auto border border-gris-850 bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b-2 border-gris-50 bg-gris-950 text-xs font-semibold text-gris-200">
                  <th className="px-4 py-3 whitespace-nowrap">Année scolaire</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Dép.</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Étab.</th>
                  {stats.allStatuts.map((st) => (
                    <th key={st} className="px-4 py-3 text-right whitespace-nowrap">
                      {st}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right whitespace-nowrap">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gris-900">
                {stats.schoolYears.map((y) => {
                  const isSelected = selectedYear === y.year;
                  return (
                    <tr
                      key={y.year}
                      onClick={() => {
                        if (isSelected) {
                          onYearChange('');
                        } else {
                          onYearChange(y.year);
                        }
                        onDeptChange('');
                        onRneChange('');
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-bleu-france-975 font-semibold'
                          : 'hover:bg-gris-950'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-mono text-xs text-bleu-france whitespace-nowrap">
                        {y.year}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-gris-425">
                        {y.deptCount}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-gris-425">
                        {y.etabCount}
                      </td>
                      {stats.allStatuts.map((st) => {
                        const v = y.byStatut[st] || 0;
                        return (
                          <td
                            key={st}
                            className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                              v === 0 ? 'text-gris-625' : 'text-gris-200'
                            }`}
                          >
                            {v.toLocaleString('fr-FR')}
                          </td>
                        );
                      })}
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-gris-50">
                        {y.count.toLocaleString('fr-FR')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Detailed breakdown table by establishment (sorted by UAI code RNE) */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-lg font-bold text-gris-50">
              Détail par établissement (classé par UAI code RNE)
            </h3>
            <p className="text-xs text-gris-425">
              Cliquez sur une ligne pour filtrer directement sur cet établissement.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gris-425"
              aria-hidden="true"
            />
            <input
              type="search"
              value={etabSearch}
              onChange={(e) => setEtabSearch(e.target.value)}
              placeholder="Filtrer RNE ou nom…"
              className="dsfr-input h-9 w-full pl-9 pr-3 text-sm text-gris-50"
              aria-label="Rechercher un établissement"
            />
          </div>
        </div>

        <div className="overflow-x-auto border border-gris-850 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b-2 border-gris-50 bg-gris-950 text-xs font-semibold text-gris-200">
                <th className="px-4 py-3 whitespace-nowrap">Code RNE</th>
                <th className="px-4 py-3">Établissement (UAI opérationnelle)</th>
                <th className="px-4 py-3 whitespace-nowrap">Dép.</th>
                {stats.allStatuts.map((st) => (
                  <th key={st} className="px-4 py-3 text-right whitespace-nowrap">
                    {st}
                  </th>
                ))}
                <th className="px-4 py-3 text-right whitespace-nowrap">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gris-900">
              {visibleEstablishments.map((e) => {
                const isSelected = selectedRne === e.rne;
                return (
                  <tr
                    key={`${e.deptCode}-${e.rne}`}
                    onClick={() => {
                      if (isSelected) {
                        onRneChange('');
                      } else {
                        if (selectedDept !== e.deptCode) {
                          onDeptChange(e.deptCode);
                        }
                        onRneChange(e.rne);
                      }
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-bleu-france-975 font-semibold'
                        : 'hover:bg-gris-950'
                    }`}
                  >
                    <td className="px-4 py-2.5 font-mono text-xs text-bleu-france whitespace-nowrap">
                      {e.rne}
                    </td>
                    <td className="px-4 py-2.5 text-gris-50">{e.nom}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-gris-425 whitespace-nowrap">
                      {e.deptCode}
                    </td>
                    {stats.allStatuts.map((st) => {
                      const v = e.byStatut[st] || 0;
                      return (
                        <td
                          key={st}
                          className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                            v === 0 ? 'text-gris-625' : 'text-gris-200'
                          }`}
                        >
                          {v.toLocaleString('fr-FR')}
                        </td>
                      );
                    })}
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-gris-50">
                      {e.count.toLocaleString('fr-FR')}
                    </td>
                  </tr>
                );
              })}
              {visibleEstablishments.length === 0 && (
                <tr>
                  <td
                    colSpan={4 + stats.allStatuts.length}
                    className="px-4 py-8 text-center text-sm text-gris-425"
                  >
                    Aucun établissement trouvé pour cette recherche.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
