// Today's hours, by the date at the show (Pacific time). Used by index.html and today-hours.html
// (which the Remote Falcon page embeds). Keep in step with the hours written on both pages and with
// the show's schedule. Hidden outside the season.
(function () {
  var FIRST_DAY = '2026-12-01', LAST_DAY = '2027-01-10';
  var LATE_DATES = ['2026-12-24'];          // nights that run to 10 PM whatever the weekday

  // Cancelled nights: 'YYYY-MM-DD': 'short reason' ('' for no reason). On that date the line reads
  // "No show tonight" instead of the hours, and it clears itself the next day.
  var NO_SHOW = {
  };

  var line = document.getElementById('today-hours');
  var label = document.getElementById('today-hours-label');
  var time = document.getElementById('today-hours-time');
  if (!line || !label || !time) return;
  function show() {
    try {
      var parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(new Date());
      var p = {};
      parts.forEach(function (x) { p[x.type] = x.value; });
      var date = p.year + '-' + p.month + '-' + p.day;
      if (date < FIRST_DAY || date > LAST_DAY) { line.hidden = true; return; }
      if (Object.prototype.hasOwnProperty.call(NO_SHOW, date)) {
        var reason = NO_SHOW[date];
        line.classList.add('no-show');
        label.textContent = reason ? '⚠️ No show tonight:' : '⚠️ No show tonight';
        time.textContent = reason || '';
      } else {
        var late = p.weekday === 'Fri' || p.weekday === 'Sat' || LATE_DATES.indexOf(date) !== -1;
        line.classList.remove('no-show');
        label.textContent = 'Today’s hours:';
        time.textContent = late ? '5:30–10 PM' : '5:30–9:30 PM';
      }
      line.hidden = false;
    } catch (e) { line.hidden = true; }
  }
  show();
  setInterval(show, 60000);                 // a page left open follows midnight
})();
