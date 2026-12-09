import { messageKeyword, normaliseKeyword } from '../../src/modules/ai-rep/messaging/messaging-keywords';

describe('opt-out and opt-in words (M3)', () => {
  it.each([
    'STOP', 'stop', 'Stop', ' STOP ', 'STOP.', 'stop!', '"stop"', 'STOP\n', '\tstop\r\n', 'STOPALL', 'stopall', 'Stop All', 'UNSUBSCRIBE', 'unsubscribe.',
    'CANCEL', 'End', 'QUIT', 'quit!!', 'ARRET', 'arret', 'ARRÊT', 'arrêt', 'Arrêt.', 'ARRÊT !', 'ＳＴＯＰ', 'st​op', '​STOP', '🛑 STOP', 'STOP 🙏', '(stop)',
  ])('%j is an opt-out', (text) => {
    expect(messageKeyword(text)).toBe('STOP');
  });

  it.each(['START', 'start', ' Start. ', 'UNSTOP', 'unstop!'])('%j is an opt-in', (text) => {
    expect(messageKeyword(text)).toBe('START');
  });

  it.each([
    '', ' ', 'please stop emailing me', 'stop calling me', "don't stop", 'stopping', 'unsubscribe me from the newsletter', 'end of week works', 'cancel my meeting tomorrow', 'quit it', 'yes', 'STOP STOP', 'ok stop', 'a'.repeat(500),
  ])('%j is not a keyword (free text is for the model)', (text) => {
    expect(messageKeyword(text)).toBeNull();
  });

  it('normalising removes accents, case, surrounding punctuation and invisible characters', () => {
    expect(normaliseKeyword('  ÀRRÊT!! ')).toBe('arret');
    expect(normaliseKeyword('​﻿Stop‍')).toBe('stop');
  });
});
