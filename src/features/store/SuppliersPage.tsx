import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Field, Loading } from '../../components/ui';
import { isSupabaseConfigured } from '../../lib/supabase';
import { fetchSuppliers, saveSupplier } from '../../services/commercialService';
import { readableError } from '../../services/inventoryService';
import type { Supplier, SupplierKind } from '../../types';
import { useWorkspaceOutletContext } from '../workspaces/workspaceContext';
import { StoreShell } from './StoreShell';

const TYPE_LABELS: Record<SupplierKind, string> = {
  products: 'Productos',
  grains: 'Granos',
  recharges: 'Recargas',
  services: 'Servicios',
  other: 'Otro',
};

interface SupplierFormState {
  id?: string;
  name: string;
  contact_name: string;
  phone: string;
  email: string;
  address: string;
  supplier_type: SupplierKind;
  visit_days: string;
  order_days: string;
  delivery_days: string;
  payment_terms: string;
  notes: string;
}

const EMPTY_FORM: SupplierFormState = {
  name: '',
  contact_name: '',
  phone: '',
  email: '',
  address: '',
  supplier_type: 'products',
  visit_days: '',
  order_days: '',
  delivery_days: '',
  payment_terms: '',
  notes: '',
};

export function SuppliersPage() {
  const { workspace } = useWorkspaceOutletContext();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setSuppliers(await fetchSuppliers(workspace.id, true));
    } catch (err) {
      setError(readableError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => { void load(); }, [load]);

  const set = <K extends keyof SupplierFormState>(key: K, value: SupplierFormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const editSupplier = (supplier: Supplier) => {
    setForm({
      id: supplier.id,
      name: supplier.name,
      contact_name: supplier.contact_name ?? '',
      phone: supplier.phone ?? '',
      email: supplier.email ?? '',
      address: supplier.address ?? '',
      supplier_type: supplier.supplier_type,
      visit_days: supplier.visit_days ?? '',
      order_days: supplier.order_days ?? '',
      delivery_days: supplier.delivery_days ?? '',
      payment_terms: supplier.payment_terms ?? '',
      notes: supplier.notes ?? '',
    });
    setNotice(null);
    setError(null);
  };

  const toggleStatus = async (supplier: Supplier) => {
    setError(null);
    try {
      await saveSupplier({
        workspace_id: workspace.id,
        id: supplier.id,
        name: supplier.name,
        status: supplier.status === 'active' ? 'inactive' : 'active',
      });
      await load();
    } catch (err) {
      setError(readableError(err));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await saveSupplier({ workspace_id: workspace.id, ...form });
      setNotice(form.id ? 'Proveedor actualizado.' : 'Proveedor registrado.');
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError(readableError(err));
    } finally {
      setSaving(false);
    }
  };

  const visible = suppliers.filter((supplier) => showInactive || supplier.status === 'active');

  return (
    <StoreShell>
      <div className="store-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Compras</p>
            <h2>Proveedores y distribuidores</h2>
            <p className="muted">Datos de contacto, días de visita y condiciones de pago.</p>
          </div>
        </header>
        {!isSupabaseConfigured ? <Alert tone="info">Configura Supabase para gestionar proveedores.</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {loading ? <Loading label="Cargando proveedores…" /> : null}

        {!loading ? (
          <div className="settings-grid">
            <Card>
              <h3>{form.id ? 'Editar proveedor' : 'Nuevo proveedor'}</h3>
              <form onSubmit={submit}>
                <Field label="Nombre" htmlFor="sup-name"><input id="sup-name" value={form.name} onChange={(event) => set('name', event.target.value)} required /></Field>
                <Field label="Tipo" htmlFor="sup-type">
                  <select id="sup-type" value={form.supplier_type} onChange={(event) => set('supplier_type', event.target.value as SupplierKind)}>
                    {(Object.keys(TYPE_LABELS) as SupplierKind[]).map((kind) => <option key={kind} value={kind}>{TYPE_LABELS[kind]}</option>)}
                  </select>
                </Field>
                <Field label="Contacto" htmlFor="sup-contact"><input id="sup-contact" value={form.contact_name} onChange={(event) => set('contact_name', event.target.value)} /></Field>
                <Field label="Teléfono" htmlFor="sup-phone"><input id="sup-phone" value={form.phone} onChange={(event) => set('phone', event.target.value)} /></Field>
                <Field label="Correo" htmlFor="sup-email"><input id="sup-email" type="email" value={form.email} onChange={(event) => set('email', event.target.value)} /></Field>
                <Field label="Dirección" htmlFor="sup-address"><input id="sup-address" value={form.address} onChange={(event) => set('address', event.target.value)} /></Field>
                <Field label="Días de visita" htmlFor="sup-visit"><input id="sup-visit" value={form.visit_days} onChange={(event) => set('visit_days', event.target.value)} placeholder="Ej.: lunes y jueves" /></Field>
                <Field label="Días de pedido" htmlFor="sup-order"><input id="sup-order" value={form.order_days} onChange={(event) => set('order_days', event.target.value)} placeholder="Ej.: viernes" /></Field>
                <Field label="Días de entrega" htmlFor="sup-delivery"><input id="sup-delivery" value={form.delivery_days} onChange={(event) => set('delivery_days', event.target.value)} placeholder="Ej.: martes" /></Field>
                <Field label="Condiciones de pago" htmlFor="sup-terms"><input id="sup-terms" value={form.payment_terms} onChange={(event) => set('payment_terms', event.target.value)} placeholder="Ej.: crédito 15 días" /></Field>
                <Field label="Notas" htmlFor="sup-notes"><textarea id="sup-notes" value={form.notes} onChange={(event) => set('notes', event.target.value)} /></Field>
                <div className="button-row">
                  <Button type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar proveedor'}</Button>
                  {form.id ? <Button type="button" variant="secondary" onClick={() => setForm(EMPTY_FORM)}>Cancelar edición</Button> : null}
                </div>
              </form>
            </Card>
            <Card>
              <div className="card-heading-row">
                <h3>Proveedores</h3>
                <label className="scanner-toggle">
                  <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
                  Mostrar inactivos
                </label>
              </div>
              <ul className="entity-list">
                {visible.map((supplier) => (
                  <li key={supplier.id}>
                    <div>
                      <strong><Link to={`../proveedores/${supplier.id}`} relative="path">{supplier.name}</Link></strong>
                      <span>
                        {TYPE_LABELS[supplier.supplier_type]}
                        {supplier.phone ? ` · ${supplier.phone}` : ''}
                        {supplier.visit_days ? ` · Visita: ${supplier.visit_days}` : ''}
                      </span>
                    </div>
                    <div className="button-row">
                      {supplier.status === 'inactive' ? <span className="badge">Inactivo</span> : null}
                      <Link to={`../proveedores/${supplier.id}`} relative="path">Ficha</Link>
                      <Button type="button" variant="secondary" onClick={() => editSupplier(supplier)}>Editar</Button>
                      <Button type="button" variant="secondary" onClick={() => void toggleStatus(supplier)}>{supplier.status === 'active' ? 'Desactivar' : 'Activar'}</Button>
                    </div>
                  </li>
                ))}
                {visible.length === 0 ? <li><div><strong>Sin proveedores registrados</strong></div></li> : null}
              </ul>
            </Card>
          </div>
        ) : null}
      </div>
    </StoreShell>
  );
}
