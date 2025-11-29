// ---------------- CONFIG ----------------
const API_KEY = "f5195dbb168246bd6047b70ef7ef1de5"; // <-- ganti
const GEO_URL = "https://api.openweathermap.org/geo/1.0/direct";
const WEATHER_URL = "https://api.openweathermap.org/data/2.5/weather";
const FORECAST_URL = "https://api.openweathermap.org/data/2.5/forecast";
const AUTO_REFRESH_MS = 5 * 60 * 1000; // 5 menit

// ---------------- DOM ----------------
const searchInput = document.getElementById("search-input");
const searchBtn = document.getElementById("search-btn");
const autocomplete = document.getElementById("autocomplete");
const locationEl = document.getElementById("location");
const timestampEl = document.getElementById("timestamp");
const tempEl = document.getElementById("temp");
const descEl = document.getElementById("desc");
const humidityEl = document.getElementById("humidity");
const windEl = document.getElementById("wind");
const weatherIconWrap = document.getElementById("weather-icon");
const forecastCards = document.getElementById("forecast-cards");
const favListEl = document.getElementById("favorite-list");
const saveFavBtn = document.getElementById("save-fav");
const loadingEl = document.getElementById("loading");
const refreshBtn = document.getElementById("refresh-btn");
const themeToggle = document.getElementById("theme-toggle");
const unitToggle = document.getElementById("unit-toggle");

// ---------------- State ----------------
let unit = localStorage.getItem("zensky_unit") || "metric"; // metric or imperial
let favorites = JSON.parse(localStorage.getItem("zensky_favs") || "[]");
let lastCity = localStorage.getItem("zensky_lastcity") || null;

// ---------------- UI Helpers ----------------
function setLoading(on){
  if(!loadingEl) return;
  // Toggle Tailwind's `hidden` class instead of the boolean `hidden` attribute
  // so CSS utility classes control visibility consistently.
  loadingEl.classList.toggle('hidden', !on);
  loadingEl.setAttribute('aria-hidden', (!on).toString());
}
function formatTemp(t){
  return Math.round(t) + (unit === "metric" ? "°C" : "°F");
}
function setUnitButton(){
  unitToggle.textContent = unit === "metric" ? "°C" : "°F";
}
function setTheme(isDark){
  document.documentElement.classList.toggle("dark", isDark);
  themeToggle.textContent = isDark ? "☀️" : "🌙";
  localStorage.setItem("zensky_theme", isDark ? "dark" : "light");
}

// ---------------- API Helpers ----------------
async function geocode(q){
  const url = `${GEO_URL}?q=${encodeURIComponent(q)}&limit=5&appid=${API_KEY}`;
  const res = await fetch(url);
  if(!res.ok) throw new Error("Gagal geocode");
  return res.json();
}
async function fetchWeatherByCoords(lat, lon){
  const url = `${WEATHER_URL}?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=${unit}`;
  const res = await fetch(url);
  if(!res.ok) throw new Error("Gagal ambil current weather");
  return res.json();
}
async function fetchForecastByCoords(lat, lon){
  const url = `${FORECAST_URL}?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=${unit}`;
  const res = await fetch(url);
  if(!res.ok) throw new Error("Gagal ambil forecast");
  return res.json();
}

// ---------------- Display ----------------
function displayCurrent(data){
  locationEl.textContent = `${data.name}, ${data.sys.country}`;
  const time = new Date(data.dt * 1000);
  timestampEl.textContent = `Updated: ${time.toLocaleString()}`;
  tempEl.textContent = formatTemp(data.main.temp);
  descEl.textContent = data.weather[0].description;
  humidityEl.textContent = data.main.humidity + "%";
  windEl.textContent = `${data.wind.speed} ${unit === "metric" ? "m/s" : "mph"}`;

  weatherIconWrap.innerHTML = `<img alt="${data.weather[0].description}" src="https://openweathermap.org/img/wn/${data.weather[0].icon}@2x.png" />`;
  localStorage.setItem("zensky_lastcity", data.name);
  lastCity = data.name;
}

function displayForecast(forecastData){
  // forecastData.list is 3-hour interval. We'll pick one per day around 12:00 local time.
  const list = forecastData.list;
  // group by date
  const byDate = {};
  list.forEach(item => {
    const d = new Date(item.dt * 1000);
    const key = d.toISOString().slice(0,10);
    if(!byDate[key]) byDate[key] = [];
    byDate[key].push(item);
  });

  // take next 5 dates (excluding today if partial)
  const dates = Object.keys(byDate).slice(0,6); // safe
  forecastCards.innerHTML = "";
  let taken = 0;
  for(let i=0;i<dates.length && taken<5;i++){
    const dayList = byDate[dates[i]];
    // choose item closest to 12:00
    dayList.sort((a,b)=>{
      const ta = Math.abs(new Date(a.dt*1000).getHours()-12);
      const tb = Math.abs(new Date(b.dt*1000).getHours()-12);
      return ta - tb;
    });
    const item = dayList[0];
    const d = new Date(item.dt*1000);
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="date">${d.toLocaleDateString(undefined, {weekday:'short', month:'short', day:'numeric'})}</div>
      <img src="https://openweathermap.org/img/wn/${item.weather[0].icon}.png" alt="${item.weather[0].description}" />
      <div class="t">${formatTemp(item.main.temp_min)} / ${formatTemp(item.main.temp_max)}</div>
      <div class="muted" style="font-size:13px">${item.weather[0].description}</div>
    `;
    forecastCards.appendChild(card);
    taken++;
  }
}

// ---------------- Favorites ----------------
function renderFavorites(){
  favListEl.innerHTML = "";
  favorites.forEach((f, idx) => {
    const li = document.createElement("li");
    li.innerHTML = `
      <span class="fav-name" role="button" tabindex="0">${f}</span>
      <button data-idx="${idx}" title="Hapus">✖</button>
    `;
    // click to load
    li.querySelector(".fav-name").addEventListener("click", ()=> {
      searchInput.value = f;
      doSearch(f);
    });
    li.querySelector("button").addEventListener("click", (e)=>{
      const i = +e.currentTarget.dataset.idx;
      favorites.splice(i,1);
      localStorage.setItem("zensky_favs", JSON.stringify(favorites));
      renderFavorites();
    });
    favListEl.appendChild(li);
  });
}

// ---------------- Main Logic ----------------
async function doSearch(q){
  try{
    setLoading(true);
    // geocode first
    const places = await geocode(q);
    if(!places || places.length === 0){
      alert("Kota tidak ditemukan.");
      setLoading(false);
      return;
    }
    const place = places[0]; // pilih paling relevan
    const lat = place.lat, lon = place.lon;
    const [weather, forecast] = await Promise.all([
      fetchWeatherByCoords(lat,lon),
      fetchForecastByCoords(lat,lon)
    ]);
    displayCurrent(weather);
    displayForecast(forecast);
  }catch(err){
    console.error(err);
    alert("Terjadi kesalahan: " + (err.message||err));
  }finally{
    setLoading(false);
    autocomplete.innerHTML = "";
  }
}

// Auto-complete handling (simple)
let acTimeout = null;
searchInput.addEventListener("input", (e)=>{
  const q = e.target.value.trim();
  if(acTimeout) clearTimeout(acTimeout);
  if(!q){ autocomplete.innerHTML = ""; return; }
  acTimeout = setTimeout(async ()=>{
    try{
      const places = await geocode(q);
      autocomplete.innerHTML = "";
      places.slice(0,6).forEach(p=>{
        const li = document.createElement("li");
        li.textContent = `${p.name}${p.state ? ", " + p.state : ""}, ${p.country}`;
        li.addEventListener("click", ()=> {
          searchInput.value = p.name;
          autocomplete.innerHTML = "";
          doSearch(p.name);
        });
        autocomplete.appendChild(li);
      });
    }catch(err){
      // ignore
    }
  }, 300);
});

// Search button & Enter key
searchBtn.addEventListener("click", ()=> {
  const q = searchInput.value.trim();
  if(q) doSearch(q);
});
searchInput.addEventListener("keydown", (e) => {
  if(e.key === "Enter"){
    e.preventDefault();
    const q = searchInput.value.trim();
    if(q) doSearch(q);
  }
});

// Save favorite
saveFavBtn.addEventListener("click", ()=>{
  if(!lastCity) return alert("Belum ada kota untuk disimpan.");
  if(!favorites.includes(lastCity)){
    favorites.push(lastCity);
    localStorage.setItem("zensky_favs", JSON.stringify(favorites));
    renderFavorites();
  } else {
    alert("Kota sudah ada di favorit.");
  }
});

// Refresh now
refreshBtn.addEventListener("click", ()=>{
  if(!lastCity) return alert("Tidak ada kota terakhir. Cari dulu.");
  doSearch(lastCity);
});

// Unit toggle
unitToggle.addEventListener("click", ()=>{
  unit = unit === "metric" ? "imperial" : "metric";
  localStorage.setItem("zensky_unit", unit);
  setUnitButton();
  // refresh existing view
  if(lastCity) doSearch(lastCity);
});

// Theme toggle
themeToggle.addEventListener("click", ()=>{
  const isDark = !document.documentElement.classList.contains("dark");
  setTheme(isDark);
});

// Auto refresh every 5 minutes
setInterval(()=>{
  if(lastCity) doSearch(lastCity);
}, AUTO_REFRESH_MS);

// On load
(function init(){
  // apply saved theme
  const savedTheme = localStorage.getItem("zensky_theme") || "light";
  setTheme(savedTheme === "dark");

  // unit
  setUnitButton();

  // favorites
  renderFavorites();

  // load last or default
  if(lastCity){
    searchInput.value = lastCity;
    doSearch(lastCity);
  } else {
    // default kota awal (bisa diubah)
    const defaultCity = "Jakarta";
    searchInput.value = defaultCity;
    doSearch(defaultCity);
  }
})();