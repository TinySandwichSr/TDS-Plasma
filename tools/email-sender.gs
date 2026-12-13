// Copyright (c) 2026 Mike Edwards. All rights reserved. See LICENSE.
/**
 * TDS Plasma email sender (Google Apps Script).
 * The app sends the G-code here, and this script emails it from your Google account
 * with the .gcode file attached. Addresses and the PIN live only in this script, not in the app.
 *
 * Setup (once, on a computer): script.google.com > New project > paste this file > fill in
 * PIN and PEOPLE > Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone >
 * Deploy > allow access > copy the Web app URL into the app (Email > Set up).
 */
const PIN = 'CHANGE-ME';            // a code you and Chris type into the app once
const PEOPLE = [                    // shown as one-tap choices in the app
  { name: 'Mike',  email: 'mike@example.com' },
  { name: 'Chris', email: 'chris@example.com' },
];
const MAX_TO = 5;

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet(e) {
  if (!e || !e.parameter || e.parameter.pin !== PIN) return out_({ ok: false, error: 'Wrong PIN.' });
  return out_({ ok: true, people: PEOPLE });
}

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.pin !== PIN) return out_({ ok: false, error: 'Wrong PIN.' });
    const re = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
    const to = (Array.isArray(d.to) ? d.to : []).map(String).map(s => s.trim()).filter(s => re.test(s)).slice(0, MAX_TO);
    if (!to.length) return out_({ ok: false, error: 'No valid email address.' });
    const name = String(d.filename || 'part.gcode').replace(/[^\w .-]/g, '').slice(0, 80) || 'part.gcode';
    const gcode = String(d.gcode || '');
    if (!gcode || gcode.length > 8e6) return out_({ ok: false, error: 'The G-code is empty or too big.' });
    const summary = String(d.summary || '').slice(0, 500);
    MailApp.sendEmail({
      to: to.join(','),
      subject: 'G-code: ' + name,
      body: 'Cut file from the TDS Plasma app.\n\n' + summary + '\n\nDry run in OpenBuilds CONTROL first.',
      name: 'TDS Plasma',
      attachments: [Utilities.newBlob(gcode, 'text/plain', name)],
    });
    return out_({ ok: true, sent: to });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}
