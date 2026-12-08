import { useEffect, useId, useState } from 'react';
import { whatsAppLink } from './whatsapp.js';

/**
 * A wa.me click-to-chat action. The button renders nothing when the supplied
 * number is missing or invalid, so screens can pass a counterparty phone that
 * the server may have withheld without showing a broken action.
 *
 * When `editable` is set the person using the screen can adjust the prefilled
 * message before opening WhatsApp. Used by admins next to a homeowner,
 * contractor or project.
 */
export default function WhatsAppButton({
  phone,
  message = '',
  label = 'Message on WhatsApp',
  editable = false,
  messageLabel = 'WhatsApp message',
}) {
  const inputId = useId();
  const [draft, setDraft] = useState(message);

  useEffect(() => {
    setDraft(message);
  }, [message, phone]);

  const link = whatsAppLink(phone, draft);
  if (!link) return null;

  return (
    <div className="space-y-2">
      {editable ? (
        <div>
          <label className="cc-label" htmlFor={inputId}>
            {messageLabel}
          </label>
          <textarea
            className="cc-input text-xs"
            id={inputId}
            onChange={(event) => setDraft(event.target.value)}
            rows="3"
            value={draft}
          />
        </div>
      ) : null}
      <a
        aria-label={label}
        className="cc-btn-ghost inline-flex min-h-11 items-center justify-center"
        href={link}
        rel="noopener noreferrer"
        target="_blank"
      >
        Message on WhatsApp
      </a>
    </div>
  );
}

/**
 * Counterparty contact block for an accepted agreement. The server removes the
 * phone number until both parties accept, so a missing number hides the block
 * instead of rendering an action the person is not allowed to use.
 */
export function AgreementWhatsApp({ role, details, version }) {
  const phone = details?.phone;
  if (!phone) return null;
  const recipient = details.businessName || details.name || role;
  return (
    <div className="rounded-sm border border-line bg-white p-4 text-sm">
      <p className="font-semibold">Contact the {role}</p>
      <p className="mt-1 text-xs text-ink/70">
        The number is shown because both parties accepted this agreement.
      </p>
      <div className="mt-3">
        <WhatsAppButton
          label={`Message ${role} on WhatsApp`}
          message={`Hello ${recipient || 'there'}, this is the ${role} about our accepted agreement (version ${version}).`}
          phone={phone}
        />
      </div>
    </div>
  );
}
