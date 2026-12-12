import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { canManageInventory } from '../../lib/inventory';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchCategories, fetchUnits, readableError, saveCategory, saveUnit } from '../../services/inventoryService';
import type { EntityStatus, InventoryUnit, ProductCategory } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

export function CategoriesPage() {
  const { workspace, role } = useWorkspaceOutletContext();
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [units, setUnits] = useState<InventoryUnit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProductCategory | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<EntityStatus>('active');
  const [unitCode, setUnitCode] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitFractional, setUnitFractional] = useState(true);
  const canManage = canManageInventory(role);

  const load = async () => {
    setLoading(true);
    try {
      const [categoryRows, unitRows] = await Promise.all([fetchCategories(workspace.id), fetchUnits(workspace.id)]);
      setCategories(categoryRows);
      setUnits(unitRows);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isSupabaseConfigured) { setLoading(false); return; }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.id]);

  const submitCategory = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await saveCategory({ id: editing?.id, workspace_id: workspace.id, name, description, status });
      setNotice(editing ? 'Categoría actualizada.' : 'Categoría creada.');
      setEditing(null);
      setName('');
      setDescription('');
      setStatus('active');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const submitUnit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await saveUnit({ workspace_id: workspace.id, code: unitCode, name: unitName, allows_fractional: unitFractional });
      setNotice('Unidad creada.');
      setUnitCode('');
      setUnitName('');
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  return (
    <StoreShell>
      <div className="store-page" data-scanner-dirty={Boolean(editing || name || description || unitCode || unitName)}>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Configuración</p>
          <h2>Categorías</h2>
          <p className="muted">Organiza el catálogo. Las unidades se conservan en configuración avanzada.</p>
        </div>
      </header>
      {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar el catálogo.</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {loading ? <Loading label="Cargando configuración…" /> : null}

      <div className="settings-grid">
        <Card>
          <h3>Categorías</h3>
          <ul className="entity-list">
            {categories.map((category) => (
              <li key={category.id}>
                <div><strong>{category.name}</strong><span>{category.description ?? ''}</span></div>
                <span className="badge">{category.status === 'active' ? 'Activa' : 'Inactiva'}</span>
                {canManage ? <button type="button" className="button button-ghost" onClick={() => { setEditing(category); setName(category.name); setDescription(category.description ?? ''); setStatus(category.status); }}>Editar</button> : null}
              </li>
            ))}
          </ul>
          {canManage ? (
            <form onSubmit={submitCategory} className="compact-form">
              <Field label="Nombre" htmlFor="category-name"><input id="category-name" value={name} onChange={(event) => setName(event.target.value)} required /></Field>
              <Field label="Descripción" htmlFor="category-description"><input id="category-description" value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
              <Field label="Estado" htmlFor="category-status">
                <select id="category-status" value={status} onChange={(event) => setStatus(event.target.value as EntityStatus)}>
                  <option value="active">Activa</option>
                  <option value="inactive">Inactiva</option>
                </select>
              </Field>
              <Button type="submit">{editing ? 'Guardar categoría' : 'Crear categoría'}</Button>
            </form>
          ) : null}
        </Card>

        <details className="filter-panel">
          <summary>Configuración avanzada de unidades</summary>
          <Card>
            <h3>Unidades base</h3>
            <p className="muted">Se usan automáticamente según el tipo de producto. Cambia esta configuración solo si conoces el impacto en el historial.</p>
            <ul className="entity-list">
              {units.map((unit) => (
                <li key={unit.id}>
                  <div><strong>{unit.name}</strong><span>{unit.code}{unit.is_system ? ' · predefinida' : ''}</span></div>
                  <span className="badge">{unit.allows_fractional ? 'Fraccionable' : 'Entera'}</span>
                </li>
              ))}
            </ul>
            {canManage ? (
              <form onSubmit={submitUnit} className="compact-form">
                <Field label="Nombre" htmlFor="unit-name"><input id="unit-name" value={unitName} onChange={(event) => setUnitName(event.target.value)} required /></Field>
                <Field label="Código" htmlFor="unit-code"><input id="unit-code" value={unitCode} onChange={(event) => setUnitCode(event.target.value)} required /></Field>
                <label className="checkbox-field"><input type="checkbox" checked={unitFractional} onChange={(event) => setUnitFractional(event.target.checked)} /> Admite cantidades fraccionarias</label>
                <Button type="submit" variant="secondary">Crear unidad</Button>
              </form>
            ) : null}
          </Card>
        </details>
      </div>
      </div>
    </StoreShell>
  );
}
