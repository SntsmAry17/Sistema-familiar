import { NavLink } from 'react-router-dom';

const links = [
  { to: '/app/tienda', label: 'Panel', end: true },
  { to: '/app/tienda/catalogo', label: 'Catálogo' },
  { to: '/app/tienda/existencias', label: 'Agregar existencias' },
  { to: '/app/tienda/categorias', label: 'Categorías' },
  { to: '/app/tienda/historial', label: 'Historial' },
];

export function StoreNav() {
  return (
    <nav className="store-nav" aria-label="Navegación de inventario">
      {links.map((link) => (
        <NavLink key={link.to} to={link.to} end={link.end}>
          {link.label}
        </NavLink>
      ))}
    </nav>
  );
}
