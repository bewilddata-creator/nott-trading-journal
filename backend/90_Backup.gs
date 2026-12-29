var BACKUP_FOLDER_ = 'Trading Journal backups';
var BACKUP_KEEP_DAYS_ = 30;

// Runs from the time trigger, so there is no UI here.
// Copy first: if the copy fails, no old backup is trashed.
function nightlyBackup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var folder = backupFolder_();
  var prefix = ss.getName() + ' backup ';
  var now = new Date();
  DriveApp.getFileById(ss.getId()).makeCopy(prefix + Utilities.formatDate(now, TZ, 'yyyy-MM-dd'), folder);

  var cutoff = now.getTime() - BACKUP_KEEP_DAYS_ * 24 * 60 * 60 * 1000;
  var files = folder.getFiles();
  while (files.hasNext()) {
    var file = files.next();
    // Only this Sheet's dated copies: hand-named files and anything else in the folder are left alone.
    var name = file.getName();
    var isCopy = name.indexOf(prefix) === 0 && /^\d{4}-\d{2}-\d{2}$/.test(name.slice(prefix.length));
    if (isCopy && file.getDateCreated().getTime() < cutoff) file.setTrashed(true);
  }
}

// Drive also returns trashed folders by name; a backup put there would be deleted with it.
function backupFolder_() {
  var found = DriveApp.getFoldersByName(BACKUP_FOLDER_);
  while (found.hasNext()) {
    var folder = found.next();
    if (!folder.isTrashed()) return folder;
  }
  return DriveApp.createFolder(BACKUP_FOLDER_);
}

// Menu handler. Old nightlyBackup triggers are removed first, so there is only ever one.
function installBackupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'nightlyBackup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('nightlyBackup').timeBased().everyDays(1).atHour(3).nearMinute(0).inTimezone(TZ).create();
  SpreadsheetApp.getActiveSpreadsheet().toast('Nightly backup is on.', 'Trading Journal');
}
