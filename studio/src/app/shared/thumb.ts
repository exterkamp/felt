import { Component, computed, input } from '@angular/core';
import { CARD_HEIGHT, CARD_WIDTH } from '@exterkamp/felt/core';
import type { Thumb } from '../../project/store';

/** A scene's layout in miniature: its felt, and a card where each pile or hand sits. */
@Component({
  selector: 'app-thumb',
  template: `
    <svg [attr.viewBox]="'0 0 ' + t().width + ' ' + t().height" preserveAspectRatio="xMidYMid meet" role="img" [attr.aria-label]="label()">
      <rect [attr.width]="t().width" [attr.height]="t().height" [attr.fill]="t().background" rx="6" />
      @for (p of t().places; track $index) {
        <rect [attr.x]="p.x - w / 2" [attr.y]="p.y - h / 2" [attr.width]="w" [attr.height]="h" rx="4"
          [attr.fill]="p.hand ? '#f2efe6' : '#e9e6dc'" stroke="#00000055" stroke-width="1.5" />
      }
    </svg>
  `,
  styles: `:host { display: block; } svg { display: block; width: 100%; height: 100%; }`,
})
export class ThumbView {
  readonly t = input.required<Thumb>({ alias: 'thumb' });
  readonly label = input('');
  protected readonly w = CARD_WIDTH;
  protected readonly h = CARD_HEIGHT;
  protected readonly size = computed(() => `${this.t().width}×${this.t().height}`);
}
