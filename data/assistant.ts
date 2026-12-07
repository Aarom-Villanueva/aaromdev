/* ---------------------------------------------------------------------------------
 * TRAMA: edita aquí precios y textos. La promo termina junto con la promo de la web
 * (data/promo.ts); después de esa fecha el asistente muestra el precio regular.
 * Solo escribe aquí lo que TRAMA ya hace hoy.
 * --------------------------------------------------------------------------------- */
export const TRAMA = {
  name: 'TRAMA: tu tienda propia con pedidos por WhatsApp',
  demoUrl: 'https://trama-opal.vercel.app',
  promoPrice: { setup: 299, monthly: 99 },
  regularPrice: { setup: 499, monthly: 129 },
  includes: [
    'Tienda propia con tu marca',
    'Catálogo por categorías con filtros',
    'Ficha de producto con tallas',
    'Bolsa de compras: el pedido te llega armado por WhatsApp',
    'Panel privado para ver tus ventas, pedidos y productos',
  ],
};
