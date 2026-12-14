import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchFinanceCategories, saveFinanceCategory } from '../../services/financeService';
import { readableError } from '../../services/inventoryService';
import type { FinanceCategory, FinanceCategoryKind } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { canWriteFinance } from './FinanceNav';

export function FinanceCategoriesPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const canWrite = canWriteFinance(role);
  const [categories, setCategories] = useState<FinanceCategory[]>([]);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<FinanceCategoryKind>('expense');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setCategories(await fetchFinanceCategories(workspace.id));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await saveFinanceCategory({ workspace_id: workspace.id, name, kind });
      setNotice('Categoría guardada.');
      setName('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const toggle = async (category: FinanceCategory) => {
    setError(null);
    try {
      await saveFinanceCategory({
        workspace_id: workspace.id,
        id: category.id,
        name: category.name,
        kind: category.kind,
        status: category.status === 'active' ? 'inactive' : 'active',
      });
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <div className="store-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Finanzas</p>
          <h2>Categorías</h2>
          <p className="muted">Clasificación de ingresos y gastos.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar categorías.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando categorías…" /> : null}

      {!loading ? (
        <div className="settings-grid">
          {canWrite ? (
            <Card>
              <h3>Nueva categoría</h3>
              <form onSubmit={submit}>
                <Field label="Nombre" htmlFor="fc-name"><input id="fc-name" value={name} onChange={(event) => setName(event.target.value)} required /></Field>
                <Field label="Tipo" htmlFor="fc-kind">
                  <select id="fc-kind" value={kind} onChange={(event) => setKind(event.target.value as FinanceCategoryKind)}>
                    <option value="expense">Gasto</option>
                    <option value="income">Ingreso</option>
                  </select>
                </Field>
                <Button type="submit">Guardar categoría</Button>
              </form>
            </Card>
          ) : null}
          <Card>
            <h3>Categorías</h3>
            <ul className="entity-list">
              {categories.map((category) => (
                <li key={category.id}>
                  <div><strong>{category.name}</strong><span>{category.kind === 'income' ? 'Ingreso' : 'Gasto'}</span></div>
                  {canWrite ? <Button type="button" variant="secondary" onClick={() => void toggle(category)}>{category.status === 'active' ? 'Desactivar' : 'Activar'}</Button> : null}
                </li>
              ))}
              {categories.length === 0 ? <li><div><strong>Sin categorías</strong></div></li> : null}
            </ul>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
