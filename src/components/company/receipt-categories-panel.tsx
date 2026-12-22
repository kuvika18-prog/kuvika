import { useCallback, useEffect, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { Panel, PanelHeader } from "@/components/shared/ui-blocks";

type Category = {
  id: string;
  company_id: string;
  name: string;
  pgc_root_code: string;
  pgc_root_name: string;
  retention_enabled: boolean;
  retention_rate: number;
  is_system: boolean;
  is_active: boolean;
  sort_order: number;
};

const ROOTS = [
  { code: "61", name: "Vendas" },
  { code: "62", name: "Serviços" },
  { code: "21.8", name: "Adiantamentos" },
];

export function ReceiptCategoriesPanel({ companyId }: { companyId: string }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState("");
  const [rootCode, setRootCode] = useState("61");
  const [retentionEnabled, setRetentionEnabled] = useState(false);
  const [retentionRate, setRetentionRate] = useState("6.5");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("receipt_categories")
      .select("id,company_id,name,pgc_root_code,pgc_root_name,retention_enabled,retention_rate,is_system,is_active,sort_order")
      .eq("company_id", companyId).order("sort_order").order("name");
    if (error) throw error;
    setCategories((data ?? []) as Category[]);
  }, [companyId]);

  useEffect(() => {
    void load().catch((error) => toast.error(error instanceof Error ? error.message : "Não foi possível carregar as categorias."));
  }, [load]);

  const add = async () => {
    const cleanName = name.trim();
    if (cleanName.length < 2) return toast.error("Indique um nome de categoria com pelo menos 2 caracteres.");
    const root = ROOTS.find((item) => item.code === rootCode);
    if (!root) return toast.error("Seleccione uma raiz PGC válida.");
    const rate = retentionEnabled ? Number(retentionRate) : 0;
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) return toast.error("A taxa deve estar entre 0 e 100.");
    setSaving(true);
    try {
      const { error } = await supabase.from("receipt_categories").insert({
        company_id: companyId, name: cleanName, pgc_root_code: root.code,
        pgc_root_name: root.name, retention_enabled: retentionEnabled,
        retention_rate: rate, is_system: false, is_active: true,
        sort_order: 100 + categories.length,
      });
      if (error) throw error;
      setName("");
      toast.success("Categoria criada.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar a categoria.");
    } finally { setSaving(false); }
  };

  const update = async (category: Category, patch: Partial<Category>) => {
    setSaving(true);
    try {
      const { error } = await supabase.from("receipt_categories").update({
        ...patch, updated_at: new Date().toISOString(),
      }).eq("id", category.id).eq("company_id", companyId);
      if (error) throw error;
      toast.success("Categoria actualizada.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível actualizar a categoria.");
    } finally { setSaving(false); }
  };

  const remove = async (category: Category) => {
    if (!window.confirm("Remover a categoria “" + category.name + "”? Os comprovativos mantêm-se; apenas ficam sem categoria.")) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("receipt_categories").delete()
        .eq("id", category.id).eq("company_id", companyId);
      if (error) throw error;
      toast.success("Categoria removida. Os comprovativos foram preservados.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível remover a categoria.");
    } finally { setSaving(false); }
  };

  return (
    <Panel>
      <PanelHeader title="Categorias gerais dos comprovativos" description="A empresa classifica cada comprovativo por natureza. O contabilista recebe a categoria e a raiz PGC associada." />
      <div className="space-y-4 p-5">
        <div className="grid gap-3 md:grid-cols-[1.3fr_1fr_1fr_auto]">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome da nova categoria" className="rounded-lg border px-3 py-2 text-sm" />
          <select value={rootCode} onChange={(event) => { setRootCode(event.target.value); setRetentionEnabled(event.target.value === "62"); }} className="rounded-lg border px-3 py-2 text-sm">
            {ROOTS.map((root) => <option key={root.code} value={root.code}>PGC {root.code} · {root.name}</option>)}
          </select>
          <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
            <input type="checkbox" checked={retentionEnabled} onChange={(event) => setRetentionEnabled(event.target.checked)} />
            Retenção provisória
            {retentionEnabled && <input aria-label="Taxa de retenção" type="number" min="0" max="100" step="0.1" value={retentionRate} onChange={(event) => setRetentionRate(event.target.value)} className="w-16 rounded border px-1 py-1" />}
            {retentionEnabled && <span>%</span>}
          </label>
          <button disabled={saving} onClick={() => void add()} className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Plus className="size-4" /> Adicionar</button>
        </div>
        <div className="divide-y rounded-lg border">
          {categories.map((category) => (
            <div key={category.id} className="grid gap-3 p-3 md:grid-cols-[1.3fr_1fr_auto_auto] md:items-center">
              <div>
                <input aria-label="Nome da categoria" value={category.name} onChange={(event) => setCategories((old) => old.map((item) => item.id === category.id ? { ...item, name: event.target.value } : item))} onBlur={(event) => { if (event.target.value.trim()) void update(category, { name: event.target.value.trim() }); }} className="w-full rounded border border-transparent px-2 py-1 text-sm font-semibold hover:border-slate-200 focus:border-slate-300" />
                <p className="px-2 text-xs text-slate-500">{category.is_system ? "Categoria padrão" : "Categoria personalizada"}</p>
              </div>
              <select value={category.pgc_root_code} onChange={(event) => { const root = ROOTS.find((item) => item.code === event.target.value)!; void update(category, { pgc_root_code: root.code, pgc_root_name: root.name }); }} className="rounded-lg border px-3 py-2 text-sm">
                {ROOTS.map((root) => <option key={root.code} value={root.code}>PGC {root.code} · {root.name}</option>)}
              </select>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={category.retention_enabled} onChange={(event) => void update(category, { retention_enabled: event.target.checked, retention_rate: event.target.checked ? Number(category.retention_rate || 6.5) : 0 })} />
                Retenção
                {category.retention_enabled ? <input aria-label={"Taxa de retenção " + category.name} type="number" min="0" max="100" step="0.1" value={category.retention_rate} onChange={(event) => setCategories((old) => old.map((item) => item.id === category.id ? { ...item, retention_rate: Number(event.target.value) } : item))} onBlur={(event) => { const rate = Number(event.target.value); if (Number.isFinite(rate) && rate >= 0 && rate <= 100) void update(category, { retention_rate: rate }); }} className="w-16 rounded border px-1 py-1" /> : <span>não configurada</span>}
                {category.retention_enabled && <span>%</span>}
              </label>
              <div className="flex items-center justify-end gap-2">
                <button disabled={saving} onClick={() => void update(category, { is_active: !category.is_active })} className="rounded-lg border px-3 py-2 text-xs font-medium">{category.is_active ? "Desactivar" : "Activar"}</button>
                <button disabled={saving} onClick={() => void remove(category)} className="rounded-lg border border-red-200 p-2 text-red-700" aria-label={"Remover " + category.name}><Trash2 className="size-4" /></button>
              </div>
            </div>
          ))}
          {!categories.length && <p className="p-5 text-sm text-slate-500">Ainda não existem categorias. As três categorias padrão são criadas automaticamente para novas empresas.</p>}
        </div>
        <p className="text-xs text-muted-foreground">A taxa configurada é uma referência de cálculo, não uma decisão fiscal automática. O contabilista deve validar o enquadramento, a factura e as excepções legais antes de confirmar qualquer retenção.</p>
      </div>
    </Panel>
  );
}
