// The compiled module lives in build/Release after a build; loading is left to the caller so a missing build is
// an error the helper can refuse on rather than a crash somewhere unrelated.
module.exports = require('./build/Release/callerid.node');
