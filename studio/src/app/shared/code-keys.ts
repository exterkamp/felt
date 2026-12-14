import { Directive } from '@angular/core';

/** Tab indents by two spaces in a code box (shift+tab takes them back), instead of leaving it. Esc then Tab still leaves. */
@Directive({
  selector: 'textarea[appCodeKeys]',
  host: { '(keydown)': 'key($event)', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' },
})
export class CodeKeys {
  private escaped = false;

  protected key(event: KeyboardEvent): void {
    const area = event.target as HTMLTextAreaElement;
    if (event.key === 'Escape') { this.escaped = true; return; }
    if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) { this.escaped = false; return; }
    // Keyboard users need a way out: Esc, then Tab, moves focus on as usual.
    if (this.escaped) { this.escaped = false; return; }
    event.preventDefault();
    const { selectionStart: a, selectionEnd: b, value } = area;
    const lineStart = value.lastIndexOf('\n', a - 1) + 1;
    if (event.shiftKey) {
      if (value.slice(lineStart, lineStart + 2) !== '  ') return;
      area.setRangeText('', lineStart, lineStart + 2, 'preserve');
      area.setSelectionRange(Math.max(lineStart, a - 2), Math.max(lineStart, b - 2));
    } else if (a === b) {
      area.setRangeText('  ', a, b, 'end');
    } else {
      area.setRangeText(value.slice(lineStart, b).replace(/^/gm, '  '), lineStart, b, 'select');
    }
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
}
