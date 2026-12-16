import { emailHtmlToText, receivedText } from '../../src/modules/ai-rep/ai-rep.email-text';
import { stripQuoted } from '../../src/modules/ai-rep/booking/booking.engine';

describe('the words of a received email', () => {
  const html =
    '<style>p{color:red}</style><div>HI</div><div><br></div><div>I would be interested in learning more.</div>' +
    '<div>I&#39;m free &amp; flexible this week.</div><div>On Wed, 16 Dec 2026 at 10:00, Info wrote:<br></div><blockquote type="cite"><p>1. Monday 9:00</p></blockquote>';

  it.each([[null], [''], [' \n ']])('reads the HTML body when the plain text is %j', (bodyText) => {
    const text = receivedText({ bodyText, bodyHtml: html });
    expect(text).toContain('I would be interested in learning more.');
    expect(text).toContain("I'm free & flexible this week.");
    expect(text).not.toContain('color:red');
  });

  it('keeps the plain text when there is one', () => {
    expect(receivedText({ bodyText: 'Yes please', bodyHtml: '<p>Other</p>' })).toBe('Yes please');
  });

  it('leaves our own quoted message out of the lead\'s words', () => {
    const own = stripQuoted(emailHtmlToText(html));
    expect(own).toContain('flexible this week');
    expect(own).not.toContain('Monday');
    expect(stripQuoted(emailHtmlToText('<p>Two works</p><blockquote><p>1. Monday</p></blockquote>'))).toBe('Two works');
  });

  it('decodes an entity once, and is empty without a body', () => {
    expect(emailHtmlToText('<p>&amp;lt;b&amp;gt;</p>')).toBe('&lt;b&gt;');
    expect(receivedText({ bodyText: null, bodyHtml: null })).toBe('');
  });
});
