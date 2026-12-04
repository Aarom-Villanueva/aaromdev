import type { Service } from '@/data/services';

export type Promo = {
  /** Aspecto de la tira superior: 'navidad' = verde con arbolitos. Por defecto, azul. */
  theme?: 'default' | 'navidad';
  /** Texto principal de la tira. */
  message: string;
  /** Fin de la promoción, con la zona horaria de Lima (-05:00). Al pasar esta hora,
   * la tira y los descuentos desaparecen solos, sin volver a publicar la web. */
  endsAt: string;
  /** Cómo se lee la fecha en la web. */
  endsLabel: string;
  /** Precio promocional por servicio. Un servicio que no aparece aquí no tiene descuento. */
  prices: Partial<Record<Service['slug'], number>>;
};

/* ---------------------------------------------------------------------------------
 * Para una promo nueva: cambia el mensaje, la fecha y los precios.
 * Para apagarla antes de tiempo: `export const promo: Promo | null = null;`
 * --------------------------------------------------------------------------------- */
export const promo: Promo | null = {
  theme: 'navidad',
  message: 'Precios navideños en páginas web, tiendas y sistemas',
  endsAt: '2026-12-10T23:59:59-05:00',
  endsLabel: '10 de diciembre',
  prices: {
    landing: 449,
    ecommerce: 1499,
    sistemas: 2099,
  },
};

export function isPromoActive(current: Promo | null, now: number = Date.now()): current is Promo {
  return Boolean(current) && now < new Date(current!.endsAt).getTime();
}
