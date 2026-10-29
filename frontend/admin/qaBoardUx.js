export const ticketDetailNeedsCloseConfirmation = (note, autoFixDirty = false) => Boolean(note?.trim() || autoFixDirty);
