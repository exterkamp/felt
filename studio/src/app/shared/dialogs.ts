import { Component, inject, signal } from '@angular/core';
import { FormField, FormRoot, form, required } from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import {
  MAT_DIALOG_DATA, MatDialog, MatDialogActions, MatDialogClose, MatDialogContent, MatDialogRef, MatDialogTitle,
} from '@angular/material/dialog';
import { MatError, MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatRadioButton, MatRadioGroup } from '@angular/material/radio';
import { firstValueFrom } from 'rxjs';
import { BOARD_PRESETS } from '../../project/project';

// The studio's dialogs: "are you sure", and "name it and pick a table",
// which both a new project and a new scene ask.

export interface ConfirmData { title: string; message: string; confirm: string }

@Component({
  selector: 'app-confirm-dialog',
  imports: [MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose, MatButton],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>{{ data.message }}</mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton [mat-dialog-close]="false" cdkFocusInitial>Cancel</button>
      <button matButton="filled" [mat-dialog-close]="true">{{ data.confirm }}</button>
    </mat-dialog-actions>`,
})
export class ConfirmDialog {
  protected readonly data = inject<ConfirmData>(MAT_DIALOG_DATA);
}

export interface NameAndTableData { title: string; name: string; preset: string; action: string }
export interface NameAndTable { name: string; preset: string }

@Component({
  selector: 'app-name-table-dialog',
  imports: [
    MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose, MatButton, MatFormField, MatLabel, MatError,
    MatInput, MatRadioGroup, MatRadioButton, FormField, FormRoot,
  ],
  template: `
    <form [formRoot]="f">
      <h2 mat-dialog-title>{{ data.title }}</h2>
      <mat-dialog-content class="body">
        <mat-form-field appearance="outline">
          <mat-label>Name</mat-label>
          <input matInput [formField]="f.name" autocomplete="off" cdkFocusInitial />
          @if (f.name().errors()[0]; as err) { <mat-error>{{ err.message }}</mat-error> }
        </mat-form-field>
        <div class="tables" id="table-label">The table</div>
        <mat-radio-group [formField]="f.preset" aria-labelledby="table-label" class="presets">
          @for (p of presets; track p.key) {
            <mat-radio-button [value]="p.key">
              <span class="preset">{{ p.name }} <small>{{ p.size }}</small></span>
            </mat-radio-button>
          }
        </mat-radio-group>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button matButton type="button" mat-dialog-close>Cancel</button>
        <button matButton="filled" type="submit">{{ data.action }}</button>
      </mat-dialog-actions>
    </form>`,
  styles: `
    .body { display: grid; gap: 0.25rem; min-width: min(22rem, 80vw); }
    .tables { font: var(--mat-sys-label-large); color: var(--mat-sys-on-surface-variant); }
    .presets { display: grid; }
    .preset small { color: var(--mat-sys-on-surface-variant); margin-inline-start: 0.4rem; }
  `,
})
export class NameAndTableDialog {
  protected readonly data = inject<NameAndTableData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<NameAndTableDialog, NameAndTable>>(MatDialogRef);
  protected readonly presets = Object.entries(BOARD_PRESETS).map(([key, p]) => {
    const [name, ...size] = p.title.split(' ');
    return { key, name, size: size.join(' ') };
  });
  private readonly draft = signal<NameAndTable>({ name: this.data.name, preset: this.data.preset });
  protected readonly f = form(this.draft, (p) => { required(p.name, { message: 'It needs a name.' }); }, {
    submission: { action: async (field) => { this.ref.close({ ...field().value(), name: field().value().name.trim() }); } },
  });
}

/** Shorthands for opening them. */
export function dialogs() {
  const dialog = inject(MatDialog);
  return {
    confirm: (data: ConfirmData) =>
      firstValueFrom(dialog.open<ConfirmDialog, ConfirmData, boolean>(ConfirmDialog, { data }).afterClosed()).then((v) => !!v),
    nameAndTable: (data: NameAndTableData) =>
      firstValueFrom(dialog.open<NameAndTableDialog, NameAndTableData, NameAndTable>(NameAndTableDialog, { data }).afterClosed()),
  };
}
