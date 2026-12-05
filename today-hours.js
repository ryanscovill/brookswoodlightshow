// Today's hours, by the date at the show (Pacific time). Used by index.html and today-hours.html
// (which the Remote Falcon page embeds). Keep in step with the hours written on both pages and with
// the show's schedule. Hidden outside the season.
(function () {
  var FIRST_DAY = '2026-12-01', LAST_DAY = '2027-01-10';
  var LATE_DATES = ['2026-12-24'];          // nights that run to 10 PM whatever the weekday
  var line = document.getElementById('today-hours');
  var time = document.getElementById('today-hours-time');
  if (!line || !time) return;
  function show() {
    try {
      var parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(new Date());
      var p = {};
      parts.forEach(function (x) { p[x.type] = x.value; });
      var date = p.year + '-' + p.month + '-' + p.day;
      if (date < FIRST_DAY || date > LAST_DAY) { line.hidden = true; return; }
      var late = p.weekday === 'Fri' || p.weekday === 'Sat' || LATE_DATES.indexOf(date) !== -1;
      time.textContent = late ? '5:30–10 PM' : '5:30–9:30 PM';
      line.hidden = false;
    } catch (e) { line.hidden = true; }
  }
  show();
  setInterval(show, 60000);                 // a page left open follows midnight
})();
