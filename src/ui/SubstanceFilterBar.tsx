import React from 'react';
import {
  SUBSTANCE_DOMAINS,
  SUBSTANCE_ROLES,
  SUBSTANCE_STATES,
  type DynamicSubcategoryChip,
  type SubstanceDomain,
  type SubstanceFilterState,
  type SubstanceRole,
  type SubstanceState298K,
} from '../kernel/substanceTaxonomy';

interface SubstanceFilterBarProps {
  filter: SubstanceFilterState;
  onChange: (next: SubstanceFilterState) => void;
  dynamicSubcategories: DynamicSubcategoryChip[];
}

function toggleItem<T>(arr: T[], item: T): T[] {
  return arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
}

export const SubstanceFilterBar: React.FC<SubstanceFilterBarProps> = ({
  filter,
  onChange,
  dynamicSubcategories,
}) => {
  const toggleDomain = (d: SubstanceDomain) => {
    const nextDomains = toggleItem(filter.domains, d);
    const nextSubs = filter.subcategories.filter((k) => {
      if (!k.startsWith('domain:')) return true;
      return nextDomains.length > 0;
    });
    onChange({ ...filter, domains: nextDomains, subcategories: nextSubs });
  };

  const toggleRole = (r: SubstanceRole) => {
    const nextRoles = toggleItem(filter.roles, r);
    const nextSubs = filter.subcategories.filter((k) => {
      if (!k.startsWith(`role-${r}:`)) return true;
      return nextRoles.includes(r);
    });
    onChange({ ...filter, roles: nextRoles, subcategories: nextSubs });
  };

  const toggleState = (st: SubstanceState298K) => {
    onChange({ ...filter, states: toggleItem(filter.states, st) });
  };

  const toggleSub = (key: string) => {
    onChange({ ...filter, subcategories: toggleItem(filter.subcategories, key) });
  };

  const hasDomainSubs = dynamicSubcategories.some((c) => c.group === 'domain');
  const hasRoleSubs = dynamicSubcategories.some((c) => c.group === 'role');

  return (
    <div className="space-y-1.5">
      {/* 第一行：合并的单行正交多选筛选条（红组本体 | 蓝组角色 | 黑组相态），取消勾选即自动全部 */}
      <div className="flex flex-wrap items-center gap-1">
        {/* 红组 · 本体 */}
        {SUBSTANCE_DOMAINS.map((dom) => {
          const active = filter.domains.includes(dom);
          return (
            <button
              key={dom}
              type="button"
              aria-pressed={active}
              onClick={() => toggleDomain(dom)}
              className={`px-2 py-0.5 border text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                active
                  ? 'bg-red-700 text-white border-red-700 font-semibold'
                  : 'border-rose-500/50 text-rose-300 bg-transparent hover:bg-red-700/15'
              }`}
              title={`化学本体：${dom}（可多选，再次点击取消）`}
            >
              {dom}
            </button>
          );
        })}

        <span className="h-4 w-px bg-slate-700 mx-1 shrink-0" aria-hidden="true" />

        {/* 蓝组 · 角色 */}
        {SUBSTANCE_ROLES.map((role) => {
          const active = filter.roles.includes(role);
          return (
            <button
              key={role}
              type="button"
              aria-pressed={active}
              onClick={() => toggleRole(role)}
              className={`px-2 py-0.5 border text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                active
                  ? 'bg-blue-700 text-white border-blue-700 font-semibold'
                  : 'border-sky-500/50 text-sky-300 bg-transparent hover:bg-blue-700/15'
              }`}
              title={`实验角色：${role}（多选同时满足，再次点击取消）`}
            >
              {role}
            </button>
          );
        })}

        <span className="h-4 w-px bg-slate-700 mx-1 shrink-0" aria-hidden="true" />

        {/* 黑组 · 常温相态 */}
        {SUBSTANCE_STATES.map((st) => {
          const active = filter.states.includes(st.code);
          return (
            <button
              key={st.code}
              type="button"
              aria-pressed={active}
              onClick={() => toggleState(st.code)}
              className={`px-2 py-0.5 border font-mono text-[calc(0.6875rem*var(--cb-text-scale))] transition-colors ${
                active
                  ? 'bg-slate-950 text-white border-slate-400 font-semibold'
                  : 'border-slate-600 text-slate-200 bg-transparent hover:bg-slate-800'
              }`}
              title={`${st.title}（可多选，再次点击取消）`}
            >
              {st.label}
            </button>
          );
        })}
      </div>

      {/* 第二行：动态交集二级标题（仅在已勾选大类且当前命中集存在有效细类时展开） */}
      {dynamicSubcategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          {dynamicSubcategories
            .filter((c) => c.group === 'domain')
            .map((chip) => {
              const active = filter.subcategories.includes(chip.key);
              return (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSub(chip.key)}
                  className={`px-1.5 py-0.5 border text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                    active
                      ? 'bg-red-700 text-white border-red-700 font-semibold'
                      : 'border-rose-500/35 text-rose-300 bg-red-700/10 hover:bg-red-700/20'
                  }`}
                  title={`${chip.parent} · ${chip.label}（当前命中 ${chip.count} 项）`}
                >
                  {chip.label}
                </button>
              );
            })}

          {hasDomainSubs && hasRoleSubs && (
            <span className="h-3.5 w-px bg-slate-700 mx-0.5 shrink-0" aria-hidden="true" />
          )}

          {dynamicSubcategories
            .filter((c) => c.group === 'role')
            .map((chip) => {
              const active = filter.subcategories.includes(chip.key);
              return (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSub(chip.key)}
                  className={`px-1.5 py-0.5 border text-[calc(0.625rem*var(--cb-text-scale))] transition-colors ${
                    active
                      ? 'bg-blue-700 text-white border-blue-700 font-semibold'
                      : 'border-sky-500/35 text-sky-300 bg-blue-700/10 hover:bg-blue-700/20'
                  }`}
                  title={`${chip.parent} · ${chip.label}（当前命中 ${chip.count} 项）`}
                >
                  {chip.label}
                </button>
              );
            })}
        </div>
      )}
    </div>
  );
};
