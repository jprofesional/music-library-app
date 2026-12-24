// The lock that marks a song as finished (BL-10, ADR-17). It is a tag inside the music file, so everyone who uses the
// same files sees it. Only the lock feature changes it: the editors and the library's tags leave it out.

/** The tag's name, as TagLib writes it in every format (TXXX:... in ID3, a freeform item in MP4...). */
export const LOCK_FIELD = 'MUSICLIBRARY_LOCKED';
export const LOCK_VALUE = '1';

export function isLockField(name: string): boolean {
  return name.trim().toUpperCase() === LOCK_FIELD;
}
