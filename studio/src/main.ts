import { bootstrapApplication } from '@angular/platform-browser';
import { setCardAssetBase } from '@exterkamp/felt';
import { App } from './app/app';
import { appConfig } from './app/app.config';

// The engine looks for card art under /cards: the felt package's own
// assets, which public/cards links to. Set before anything draws a card.
setCardAssetBase('/cards');

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
