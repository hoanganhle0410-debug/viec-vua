// Âm lịch Việt Nam (giờ GMT+7). Thuật toán của Hồ Ngọc Đức (thiên văn, Jean Meeus).
// VUA.lunar(y, m, d) -> { d, m, y, leap }
(function () {
  const PI = Math.PI, TZ = 7, INT = Math.floor;
  function jdFromDate(dd, mm, yy) {
    const a = INT((14 - mm) / 12), y = yy + 4800 - a, m = mm + 12 * a - 3;
    let jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - INT(y / 100) + INT(y / 400) - 32045;
    if (jd < 2299161) jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083;
    return jd;
  }
  function newMoon(k) {
    const T = k / 1236.85, T2 = T * T, T3 = T2 * T, dr = PI / 180;
    let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
    Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
    const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
    const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
    const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
    let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
    C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
    C1 = C1 - 0.0004 * Math.sin(dr * 3 * Mpr);
    C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
    C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
    C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
    C1 = C1 + 0.0010 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
    const deltat = T < -11 ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
      : -0.000278 + 0.000265 * T + 0.000262 * T2;
    return Jd1 + C1 - deltat;
  }
  function sunLong(jdn) {
    const T = (jdn - 2451545.0) / 36525, T2 = T * T, dr = PI / 180;
    const M = 357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
    const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
    let DL = (1.914600 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
    DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.000290 * Math.sin(dr * 3 * M);
    let L = (L0 + DL) * dr;
    L = L - PI * 2 * INT(L / (PI * 2));
    return L;
  }
  const getNewMoonDay = (k) => INT(newMoon(k) + 0.5 + TZ / 24);
  const getSunLongitude = (d) => INT(sunLong(d - 0.5 - TZ / 24) / PI * 6);
  function getLunarMonth11(yy) {
    const off = jdFromDate(31, 12, yy) - 2415021;
    const k = INT(off / 29.530588853);
    let nm = getNewMoonDay(k);
    if (getSunLongitude(nm) >= 9) nm = getNewMoonDay(k - 1);
    return nm;
  }
  function getLeapMonthOffset(a11) {
    const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
    let last, i = 1, arc = getSunLongitude(getNewMoonDay(k + i));
    do { last = arc; i++; arc = getSunLongitude(getNewMoonDay(k + i)); } while (arc !== last && i < 14);
    return i - 1;
  }
  function lunar(yy, mm, dd) {
    const dayNumber = jdFromDate(dd, mm, yy);
    const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
    let monthStart = getNewMoonDay(k + 1);
    if (monthStart > dayNumber) monthStart = getNewMoonDay(k);
    let a11 = getLunarMonth11(yy), b11 = a11, lunarYear;
    if (a11 >= monthStart) { lunarYear = yy; a11 = getLunarMonth11(yy - 1); }
    else { lunarYear = yy + 1; b11 = getLunarMonth11(yy + 1); }
    const lunarDay = dayNumber - monthStart + 1;
    const diff = INT((monthStart - a11) / 29);
    let lunarLeap = false, lunarMonth = diff + 11;
    if (b11 - a11 > 365) {
      const leapMonthDiff = getLeapMonthOffset(a11);
      if (diff >= leapMonthDiff) { lunarMonth = diff + 10; if (diff === leapMonthDiff) lunarLeap = true; }
    }
    if (lunarMonth > 12) lunarMonth -= 12;
    if (lunarMonth >= 11 && diff < 4) lunarYear -= 1;
    return { d: lunarDay, m: lunarMonth, y: lunarYear, leap: lunarLeap };
  }

  // Ngày lễ. official = nghỉ lễ theo Bộ luật Lao động (khoanh tròn đậm); còn lại = ngày kỷ niệm (khoanh nét mảnh).
  const SOLAR = {
    '1-1': ['Tết DL', 'Tết Dương lịch', 1],
    '2-14': ['Valentine', 'Lễ Tình nhân', 0],
    '3-8': ['QT Phụ nữ', 'Quốc tế Phụ nữ', 0],
    '4-30': ['Thống nhất', 'Giải phóng miền Nam, thống nhất đất nước', 1],
    '5-1': ['QT Lao động', 'Quốc tế Lao động', 1],
    '6-1': ['Thiếu nhi', 'Quốc tế Thiếu nhi', 0],
    '7-27': ['Thương binh', 'Ngày Thương binh, liệt sĩ', 2], // nghỉ từ 2027
    '9-2': ['Quốc khánh', 'Quốc khánh', 1],
    '10-20': ['PN Việt Nam', 'Phụ nữ Việt Nam', 0],
    '11-20': ['Nhà giáo', 'Nhà giáo Việt Nam', 0],
    '11-24': ['Văn hóa VN', 'Ngày Văn hóa Việt Nam', 1],
    '12-24': ['Noel', 'Đêm Giáng sinh', 0],
    '12-25': ['Giáng sinh', 'Lễ Giáng sinh', 0],
  };
  const LUNAR = {
    '1-1': ['Mùng 1 Tết', 'Tết Nguyên đán (mùng 1)', 1],
    '1-2': ['Mùng 2 Tết', 'Tết Nguyên đán (mùng 2)', 1],
    '1-3': ['Mùng 3 Tết', 'Tết Nguyên đán (mùng 3)', 1],
    '1-15': ['Rằm Giêng', 'Rằm tháng Giêng', 0],
    '3-10': ['Giỗ Tổ', 'Giỗ Tổ Hùng Vương', 1],
    '7-15': ['Vu Lan', 'Lễ Vu Lan', 0],
    '8-15': ['Trung thu', 'Tết Trung thu', 0],
    '12-23': ['Ông Táo', 'Ông Công, ông Táo', 0],
  };
  function holiday(yy, mm, dd, lu) {
    lu = lu || lunar(yy, mm, dd);
    let h = SOLAR[`${mm}-${dd}`];
    if (h && h[2] === 2) h = [h[0], h[1], yy >= 2027 ? 1 : 0];
    if (!lu.leap) h = LUNAR[`${lu.m}-${lu.d}`] || h;
    // Giao thừa: ngày cuối tháng Chạp (ngày kế tiếp là mùng 1 Tết)
    if (!h && lu.m === 12 && !lu.leap) {
      const t = new Date(yy, mm - 1, dd + 1), n = lunar(t.getFullYear(), t.getMonth() + 1, t.getDate());
      if (n.m === 1 && n.d === 1) h = ['Giao thừa', 'Giao thừa', 1];
    }
    return h ? { short: h[0], name: h[1], official: h[2] === 1 } : null;
  }
  window.VUA_LUNAR = { lunar, holiday };
})();
