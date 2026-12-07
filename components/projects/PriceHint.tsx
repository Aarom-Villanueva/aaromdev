'use client';

import { services } from '@/data/services';
import type { ProjectCategory } from '@/data/projects';
import { usePromo } from '@/hooks/usePromo';
import { formatSoles } from '@/lib/format';

/** "Algo así, desde S/1,499": the price of the service that matches the project's category,
 * with the promo price while it lasts. Lives on the client because the promo expires by date. */
export default function PriceHint({ category }: { category: ProjectCategory }) {
  const promo = usePromo();
  const service = services.find((item) => item.examples === category);
  if (!service) return null;

  const promoPrice = promo?.prices[service.slug];
  return (
    <p className="text-[13px] leading-relaxed text-white/50">
      Algo así para tu negocio:{' '}
      {promoPrice !== undefined && promo ? (
        <>
          <span className="font-semibold text-white">desde {formatSoles(promoPrice)}</span>{' '}
          <span className="text-white/35 line-through">{formatSoles(service.price)}</span>{' '}
          <span className="text-[#A9C5FF]">hasta el {promo.endsLabel}</span>
        </>
      ) : (
        <span className="font-semibold text-white">desde {formatSoles(service.price)}</span>
      )}
    </p>
  );
}
