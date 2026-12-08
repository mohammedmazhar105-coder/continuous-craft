import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import WhatsAppButton, { AgreementWhatsApp } from './WhatsAppButton.jsx';
import { whatsAppLink } from './whatsapp.js';

describe('whatsAppLink', () => {
  it('normalises Indian mobiles to 91 plus ten digits and encodes the message', () => {
    expect(whatsAppLink('9876543210', 'Hello Asha & team')).toBe(
      'https://wa.me/919876543210?text=Hello%20Asha%20%26%20team'
    );
    expect(whatsAppLink('+91 98765 43210')).toBe('https://wa.me/919876543210');
    expect(whatsAppLink('09876543210')).toBe('https://wa.me/919876543210');
    expect(whatsAppLink('919876543210')).toBe('https://wa.me/919876543210');
  });

  it('returns no link when the number is missing or invalid', () => {
    expect(whatsAppLink('')).toBeNull();
    expect(whatsAppLink('12345')).toBeNull();
    expect(whatsAppLink('5123456789')).toBeNull();
  });
});

describe('WhatsAppButton', () => {
  it('renders an encoded wa.me link that opens in a new tab', () => {
    render(<WhatsAppButton label="Message Asha" message="Hello Asha & team" phone="9876543210" />);

    const link = screen.getByRole('link', { name: 'Message Asha' });
    expect(link).toHaveAttribute('href', 'https://wa.me/919876543210?text=Hello%20Asha%20%26%20team');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('renders nothing when the counterparty contact is not allowed', () => {
    const { container } = render(<WhatsAppButton message="Hello" phone="" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lets an admin edit the prefilled message before opening WhatsApp', () => {
    render(<WhatsAppButton editable label="Message homeowner" message="Default text" phone="9876543210" />);

    fireEvent.change(screen.getByLabelText('WhatsApp message'), { target: { value: 'Updated text' } });

    expect(screen.getByRole('link', { name: 'Message homeowner' })).toHaveAttribute(
      'href',
      'https://wa.me/919876543210?text=Updated%20text'
    );
  });
});

describe('AgreementWhatsApp', () => {
  it('links to the contractor only when the agreement reveals the number', () => {
    render(
      <AgreementWhatsApp
        details={{ businessName: 'Alpha Interiors', phone: '9876543210' }}
        role="contractor"
        version={3}
      />
    );

    const link = screen.getByRole('link', { name: 'Message contractor on WhatsApp' });
    expect(link).toHaveAttribute(
      'href',
      'https://wa.me/919876543210?text=Hello%20Alpha%20Interiors%2C%20this%20is%20the%20contractor%20about%20our%20accepted%20agreement%20(version%203).'
    );
  });

  it('renders nothing when the server withheld the counterparty number', () => {
    const { container } = render(
      <AgreementWhatsApp details={{ businessName: 'Alpha Interiors' }} role="contractor" version={3} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
