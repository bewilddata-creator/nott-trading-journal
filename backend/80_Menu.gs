// Container-bound script: onOpen is a simple trigger, no installation needed.
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Trading Journal')
    .addItem('Refresh app data', 'refreshAppData')
    .addItem('Import old tracker: dry run', 'importDryRun')
    .addItem('Import old tracker: import', 'importRun')
    .addItem('Import old tracker: replace imported rows', 'importReplace')
    .addItem('Turn on nightly backup', 'installBackupTrigger')
    .addToUi();
}

// After hand edits in the Sheet: bump DATA_VERSION so open apps refetch.
// withLock_ bumps the version itself when fn returns, so fn does nothing.
function refreshAppData() {
  withLock_(function () { return true; });
  SpreadsheetApp.getActiveSpreadsheet().toast('Done. Reload the app to see your changes.', 'Trading Journal');
}
