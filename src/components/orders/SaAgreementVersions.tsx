'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Eye, FileText, Loader2 } from 'lucide-react';
import { useDateFormatters } from '@/lib/useDateFormatters';
import {
  downloadAgreementPdf, listAgreementVersions, previewAgreementPdf, type AgreementVersion,
} from '@/lib/orderPaperwork';
import AgreementPdfPreview from './AgreementPdfPreview';
import { AGREEMENT_BUTTON } from '@/types/saRequest';

/**
 * The agreement as files — the client's Shipper Agreement in Client
 * Confirmation, or with `party="carrier"` the Dispatch Sheet (Rate Con) in the
 * Carrier section. See src/lib/signedAgreements.ts.
 *
 * The newest copy is drawn first as its own card with Preview and PDF, because
 * "open the Rate Con" is what people come to this box for; earlier copies fold
 * under it, newest first. Until 2026-12-16 every copy sat behind one toggle in
 * the middle of the box, with nothing marking which one mattered.
 *
 * That means the list is read when the box is drawn rather than when opened:
 * one request, a handful of document reads (the load's signing links and
 * their versions), on the order page only.
 */
export default function SaAgreementVersions({ orderId, signed, refreshKey, party = 'client' }: {
  orderId: string;
  /** The carrier's agreement, on the Carrier section. */
  party?: 'client' | 'carrier';
  /** The order carries the e-signature — offer the signed PDF straight away. */
  signed: boolean;
  refreshKey?: unknown;
}) {
  const { formatDateTime } = useDateFormatters();
  const [showEarlier, setShowEarlier] = useState(false);
  const [versions, setVersions] = useState<AgreementVersion[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ url: string; name: string; title: string } | null>(null);
  const doc = party === 'carrier' ? 'Dispatch Sheet (Rate Con)' : 'Shipper Agreement (SA)';
  const short = AGREEMENT_BUTTON[party];

  useEffect(() => {
    let cancelled = false;
    setError('');
    listAgreementVersions(orderId, party)
      .then((v) => { if (!cancelled) setVersions(v); })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load the versions'); });
    return () => { cancelled = true; };
  }, [orderId, party, refreshKey]);

  const closePreview = useCallback(() => {
    setPreview((p) => { if (p) URL.revokeObjectURL(p.url); return null; });
  }, []);

  async function download(key: string, ref?: string) {
    setBusy(key);
    setError('');
    try {
      await downloadAgreementPdf(orderId, ref, party);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not build the PDF');
    } finally {
      setBusy('');
    }
  }

  async function show(key: string, title: string, ref?: string) {
    setBusy(`view-${key}`);
    setError('');
    try {
      const { url, name } = await previewAgreementPdf(orderId, ref, party);
      setPreview({ url, name, title });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not build the PDF');
    } finally {
      setBusy('');
    }
  }

  // Saves the file already on screen rather than rendering it a second time.
  function saveShown() {
    if (!preview) return;
    const a = document.createElement('a');
    a.href = preview.url;
    a.download = preview.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const smallButton = 'inline-flex items-center gap-1 px-2.5 py-1 border border-gray-300 bg-white text-gray-700 text-xs font-medium rounded-lg hover:bg-gray-50 disabled:opacity-50';

  const previewButton = (key: string, title: string, ref?: string, className = smallButton) => (
    <button type="button" onClick={() => void show(key, title, ref)} disabled={busy !== ''} className={className}>
      {busy === `view-${key}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
      Preview
    </button>
  );

  const pdfButton = (key: string, ref?: string, label = 'PDF', className = smallButton) => (
    <button type="button" onClick={() => void download(key, ref)} disabled={busy !== ''} className={className}>
      {busy === key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
      {label}
    </button>
  );

  // The list comes back newest first (src/lib/signedAgreements.ts). The one
  // still standing is the card; a cancelled link (the load changed hands) is
  // never "the latest", so when every copy is cancelled the newest is shown
  // with its VOID mark rather than nothing.
  const latest = versions?.find((v) => v.current && !v.revoked) ?? versions?.[0] ?? null;
  const earlier = versions?.filter((v) => v !== latest) ?? [];
  const isVoid = (v: AgreementVersion) => v.revoked || Boolean(v.supersededAt);
  // An e-signature on the order whose copy is not the card (it should be —
  // this is the belt and braces) keeps its own download, as before.
  const signedElsewhere = signed && versions !== null && !latest?.signed;

  const voidTag = (
    <span className="ml-1.5 rounded bg-red-50 px-1.5 py-px text-[10px] font-bold tracking-wide text-red-700">VOID</span>
  );

  if (versions === null && !error) {
    return (
      <p data-es className="mt-3 flex items-center gap-1.5 text-xs text-gray-500">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />Loading…
      </p>
    );
  }

  // Nothing sent yet: the status line above already says so.
  if (versions && versions.length === 0 && !signed) return null;

  return (
    <div className="mt-3 space-y-2">
      {latest && (
        <div className={`rounded-lg border px-3 py-2.5 ${latest.signed ? 'border-green-200 bg-green-50' : 'border-brand-200 bg-brand-50'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2.5">
              <FileText className={`mt-0.5 h-5 w-5 shrink-0 ${latest.signed ? 'text-green-700' : 'text-brand-700'}`} />
              <div className="min-w-0 text-xs">
                <p className="text-sm font-semibold text-gray-900">
                  {latest.signed ? `Signed ${short}` : `Latest ${short}`}
                  <span className="ml-1.5 font-normal text-gray-500">· version {latest.version}</span>
                  {isVoid(latest) && voidTag}
                </p>
                <p className="text-gray-600">
                  {latest.sentAt ? <>Sent {formatDateTime(new Date(latest.sentAt))}</> : 'Sent'}
                  {latest.sentTo && <> to {latest.sentTo}</>}
                </p>
                {latest.signed ? (
                  <p className="text-green-700">
                    Signed by {latest.signed.name}{latest.signed.title && ` (${latest.signed.title})`} · {formatDateTime(new Date(latest.signed.at))}
                  </p>
                ) : (
                  <p data-es className="text-gray-500">Not signed</p>
                )}
                {latest.revoked && <p className="text-amber-700">Link cancelled — the load moved to another {party === 'carrier' ? 'carrier' : 'client'}</p>}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {previewButton(latest.ref, `${doc} version ${latest.version}`, latest.ref)}
              {pdfButton(latest.ref, latest.ref, 'Download PDF',
                latest.signed
                  ? 'inline-flex items-center gap-1 px-3 py-1 bg-green-600 text-white text-xs font-semibold rounded-lg hover:bg-green-700 disabled:opacity-50'
                  : 'inline-flex items-center gap-1 px-3 py-1 bg-brand-600 text-white text-xs font-semibold rounded-lg hover:bg-brand-700 disabled:opacity-50')}
            </div>
          </div>
        </div>
      )}

      {signedElsewhere && (
        <div className="flex flex-wrap items-center gap-2">
          {pdfButton('signed', undefined, `Download signed ${short}`,
            'inline-flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white text-xs font-semibold rounded-lg hover:bg-green-700 disabled:opacity-50 transition')}
          {previewButton('signed', `Signed ${doc}`)}
        </div>
      )}

      {earlier.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowEarlier((v) => !v)}
            className="flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-gray-900">
            {showEarlier ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            Earlier {short} versions ({earlier.length})
          </button>
          {showEarlier && (
            <ul className="mt-1 divide-y divide-gray-100 rounded-lg border border-gray-200">
              {earlier.map((v) => (
                <li key={v.ref} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                  <div className="min-w-0 text-xs text-gray-500">
                    <span className="font-semibold text-gray-800">Version {v.version}</span>
                    {isVoid(v) && voidTag}
                    <span className="ml-1.5">
                      · {v.sentAt ? <>Sent {formatDateTime(new Date(v.sentAt))}</> : 'Sent'}{v.sentTo && <> to {v.sentTo}</>}
                    </span>
                    {v.signed
                      ? <span className="text-green-700"> · Signed by {v.signed.name}{v.signed.title && ` (${v.signed.title})`}</span>
                      : <span> · not signed</span>}
                    {v.supersededAt && <span className="text-gray-400"> · replaced {formatDateTime(new Date(v.supersededAt))}</span>}
                    {v.revoked && <span className="text-amber-700"> · link cancelled, the load moved to another {party === 'carrier' ? 'carrier' : 'client'}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    {previewButton(v.ref, `${doc} version ${v.version}`, v.ref)}
                    {pdfButton(v.ref, v.ref)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {preview && (
        <AgreementPdfPreview url={preview.url} title={preview.title} onClose={closePreview} onDownload={saveShown} />
      )}
    </div>
  );
}
