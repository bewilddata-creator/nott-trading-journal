var BACKEND_VERSION = 'p3-1';
var TZ = 'Asia/Bangkok';
var TRADING_DAY_START_HOUR = 7;
var SESSION_DAYS = 30;
var CACHE_TTL_SECONDS = 21600;
var CACHE_CHUNK_CHARS = 30000;

var SCHEMA = {
  Trades: {
    headers: ['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type', 'total_size', 'size_count', 'total_vol', 'strategy', 'rule_break', 'entry_price', 'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after', 'grade', 'grade_note', 'source', 'created_at', 'updated_at'],
    dates: ['date_opened', 'date_sold'],
    datetimes: ['created_at', 'updated_at'],
    booleans: []
  },
  Sizes: {
    headers: ['trade_id', 'seq', 'date', 'size'],
    dates: ['date'],
    datetimes: [],
    booleans: []
  },
  Fees: {
    headers: ['id', 'date', 'trade_id', 'fee_type', 'amount', 'note', 'created_at', 'updated_at'],
    dates: ['date'],
    datetimes: ['created_at', 'updated_at'],
    booleans: []
  },
  Lists: {
    headers: ['list', 'value', 'parent', 'active', 'sort'],
    dates: [],
    datetimes: [],
    booleans: ['active']
  },
  Config: {
    headers: ['key', 'value'],
    dates: [],
    datetimes: [],
    booleans: []
  }
};

var TRADE_RULES = {
  status: ['open', 'closed'],
  type: ['LONG', 'SHORT'],
  rule_break: ['No', 'Yes', 'Yes and No'],
  grade: ['', 'green', 'yellow', 'red'],
  textMax: 60,
  noteMax: 500,
  feelingMax: 5000,
  sizesMax: 50,
  idMax: 64
};

var FEE_RULES = { fee_type: ['funding', 'trading', 'both'], noteMax: 500, idMax: 64 };
