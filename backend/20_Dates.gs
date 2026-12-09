// Trading day runs 07:00 to 06:59 Bangkok time: shift back by the start hour, then take the Bangkok calendar date.
function tradingDate_(date) {
  var shifted = new Date(date.getTime() - TRADING_DAY_START_HOUR * 3600 * 1000);
  return Utilities.formatDate(shifted, TZ, 'yyyy-MM-dd');
}
