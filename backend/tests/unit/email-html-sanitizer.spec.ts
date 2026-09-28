import { sanitizeIncomingEmailHtml } from '../../src/common/utils/email-html-sanitizer';

describe('sanitizeIncomingEmailHtml', () => {
    it('removes executable HTML and event handlers', () => {
        const result = sanitizeIncomingEmailHtml(`
            <p onclick="alert(1)">Hello <strong>team</strong></p>
            <script>alert(document.cookie)</script>
            <img src="https://tracker.example/pixel.gif" onerror="alert(2)" alt="Logo">
            <form action="https://attacker.example"><input autofocus onfocus="alert(3)"></form>
            <iframe src="https://attacker.example"></iframe>
        `) || '';

        expect(result).toContain('<p>Hello <strong>team</strong></p>');
        expect(result).not.toMatch(/script|onclick|onerror|onfocus|autofocus|<form|<input|<iframe/i);
        expect(result).not.toContain('https://tracker.example');
        expect(result).toContain('data-remote-image-blocked="true"');
    });

    it('removes dangerous links and prevents top-window navigation', () => {
        const result = sanitizeIncomingEmailHtml(`
            <a href="javascript:alert(1)" target="_top">Bad</a>
            <a href="data:text/html,<script>alert(1)</script>">Data</a>
            <a href="https://example.com/account">Safe</a>
            <a href="mailto:sales@example.com">Mail</a>
        `) || '';

        expect(result).not.toMatch(/javascript:|data:text|target="_top"/i);
        expect(result).toContain('href="https://example.com/account"');
        expect(result).toContain('href="mailto:sales@example.com"');
        expect(result.match(/target="_blank"/g)).toHaveLength(4);
        expect(result.match(/rel="noopener noreferrer nofollow"/g)).toHaveLength(4);
    });

    it('removes SVG and nested script payloads while preserving safe formatting', () => {
        const result = sanitizeIncomingEmailHtml(`
            <svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><a href="javascript:alert(2)"><text>bad</text></a></svg>
            <h2>Quarterly update</h2>
            <table><tbody><tr><td colspan="2">Revenue</td></tr></tbody></table>
            <ul><li><em>First</em></li><li><code>Second</code></li></ul>
        `) || '';

        expect(result).not.toMatch(/<svg|<script|javascript:|<text/i);
        expect(result).toContain('<h2>Quarterly update</h2>');
        expect(result).toContain('<td colspan="2">Revenue</td>');
        expect(result).toContain('<li><em>First</em></li>');
    });

    it('preserves embedded raster images but blocks SVG data and remote tracking images', () => {
        const result = sanitizeIncomingEmailHtml(`
            <img src="cid:logo@example" alt="CID logo">
            <img src="data:image/png;base64,iVBORw0KGgo=" alt="Embedded logo">
            <img src="data:image/svg+xml;base64,PHN2Zy8+" alt="SVG">
            <img src="//tracker.example/open.gif" alt="Tracker">
        `) || '';

        expect(result).toContain('src="cid:logo@example"');
        expect(result).toContain('src="data:image/png;base64,iVBORw0KGgo="');
        expect(result).not.toContain('image/svg+xml');
        expect(result).not.toContain('tracker.example');
        expect(result.match(/data-remote-image-blocked="true"/g)).toHaveLength(2);
    });

    it('returns null for absent HTML bodies', () => {
        expect(sanitizeIncomingEmailHtml(null)).toBeNull();
        expect(sanitizeIncomingEmailHtml('   ')).toBeNull();
    });
});
