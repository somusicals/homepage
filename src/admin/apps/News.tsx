/** Übersicht der Beiträge („Aktuelles“) */
import { useState } from 'preact/hooks';
import { api, errorMessage } from '../api';
import { Thumb, useMedia } from '../media';
import { confirmDialog, Empty, formatDate, formatDateTime, Icon, PageHead, toast } from '../ui';

type NewsRow = { id: number; slug: string; title: string; date: string; image: string; published: boolean; publishAt: string; updatedAt: string };

export default function News({ news: initial }: { news: NewsRow[] }) {
  const [news, setNews] = useState(initial);
  const { byId } = useMedia();

  const remove = async (n: NewsRow) => {
    const ok = await confirmDialog({ title: 'Beitrag löschen?', message: <p>„{n.title}“ wird endgültig gelöscht.</p>, confirmLabel: 'Löschen', danger: true });
    if (!ok) return;
    try {
      await api('DELETE', `news/${n.id}`);
      setNews(news.filter((x) => x.id !== n.id));
      toast('Beitrag gelöscht.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <>
      <PageHead
        title="Aktuelles"
        intro="Beiträge erscheinen auf der Seite „Aktuelles“ und – je nach Einstellung – auf der Startseite."
        actions={
          <a class="btn btn--primary" href="/admin/beitraege/neu">
            <Icon name="plus" />
            Neuer Beitrag
          </a>
        }
      />
      {news.length === 0 ? (
        <Empty icon="newspaper" title="Noch keine Beiträge.">
          <a class="btn btn--primary" href="/admin/beitraege/neu">
            Ersten Beitrag schreiben
          </a>
        </Empty>
      ) : (
        <ul class="news-list">
          {news.map((n) => (
            <li key={n.id} class="news-row">
              <Thumb item={byId.get(n.image)} size="m" />
              <div class="news-row-text">
                <a href={`/admin/beitraege/${n.id}`} class="row-link">
                  {n.title}
                </a>
                <p class="muted">
                  {formatDate(n.date)} · {!n.published ? (
                    <span class="chip chip--muted">Entwurf</span>
                  ) : n.publishAt && Date.parse(n.publishAt) > Date.now() ? (
                    <span class="chip chip--stand">
                      <Icon name="clock" /> Geplant: {formatDateTime(n.publishAt)}
                    </span>
                  ) : (
                    <span class="chip chip--ok">Veröffentlicht</span>
                  )}
                </p>
              </div>
              <div class="cell-actions">
                <a class="btn btn--small" href={`/admin/beitraege/${n.id}`}>
                  <Icon name="edit" />
                  Bearbeiten
                </a>
                <a class="btn btn--small btn--ghost" href={`/aktuelles/${n.slug}`} target="_blank" rel="noopener" aria-label={`„${n.title}“ ansehen`}>
                  <Icon name="external" />
                </a>
                <button type="button" class="btn btn--small btn--ghost btn--danger-ghost" onClick={() => void remove(n)} aria-label={`„${n.title}“ löschen`}>
                  <Icon name="trash" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
