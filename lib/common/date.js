function getCurrentTime(date = new Date()) {
    let date_ob = date.toLocaleString('zh-TW', {timeZone: 'Asia/Taipei'});
    return date_ob;
}

module.exports = {
    getCurrentTime,
};
