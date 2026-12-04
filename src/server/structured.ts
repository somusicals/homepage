/** schema.org-Events für Suchmaschinen (Rich Results) */
import { config } from './config';
import type { RenderCtx } from './render';

export function eventsJsonLd(ctx: RenderCtx) {
  const { site, season } = ctx;
  return ctx.shows.map((show) => {
    const end = new Date(Date.parse(show.start) + season.durationMinutes * 60_000);
    return {
      '@context': 'https://schema.org',
      '@type': 'MusicEvent',
      name: `${site.club.name} – ${season.title}${season.tagline ? `: ${season.tagline}` : ''}`,
      description: season.program.map((p) => `${p.part}: ${p.title}`).join(' · ') || undefined,
      startDate: show.start,
      endDate: end.toISOString(),
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      image: [`${config.siteUrl}/icon-512.png`],
      location: {
        '@type': 'Place',
        name: site.venue.name,
        address: {
          '@type': 'PostalAddress',
          streetAddress: site.venue.street || undefined,
          postalCode: site.venue.zip,
          addressLocality: site.venue.city,
          addressCountry: 'DE',
        },
      },
      offers: {
        '@type': 'Offer',
        url: show.href,
        availability: show.soldOut ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
        validFrom: season.saleStart || undefined,
      },
      performer: { '@type': 'PerformingGroup', name: site.club.legalName },
      organizer: { '@type': 'Organization', name: site.club.legalName, url: `${config.siteUrl}/` },
    };
  });
}
