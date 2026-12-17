import { state } from './state.js';
import { shell } from './shell.js';
import { libraryMarkup } from './catalog.js';
import { setlistsMarkup } from './setlists.js';
import { cloudHint, connectionMarkup } from './connection-view.js';
import { remoteMarkup } from './remote.js';
import { viewerMarkup } from './viewer.js';

export function screenMarkup() {
  if (state.tab === 'library') {
    return shell(libraryMarkup(cloudHint()));
  } else if (state.tab === 'setlists') {
    return shell(setlistsMarkup());
  } else if (state.tab === 'live') {
    return shell(remoteMarkup());
  } else if (state.tab === 'viewer') {
    return shell(viewerMarkup());
  } else {
    return shell(connectionMarkup());
  }
}
