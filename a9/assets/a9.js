(function () {
  const UZ_PREFIX = '998';
  const LOCAL_DIGITS = 9;
  let gameFinished = false;
  let timerStarted = false;
  let timerInterval = null;

  const giftOpenSvg =
    '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<rect x="10" y="46" width="80" height="49" rx="3" fill="#e0e0e0" stroke="#bbb" stroke-width="1.5"/>' +
    '<rect x="44" y="46" width="12" height="49" fill="#bbb"/>' +
    '<rect x="4" y="28" width="88" height="14" rx="3" fill="#d0d0d0" stroke="#bbb" stroke-width="1.5" transform="rotate(-18 4 28)"/>' +
    '<rect x="44" y="18" width="12" height="20" fill="#aaa" transform="rotate(-18 4 28)"/>' +
    '</svg>';

  function getLocalDigits(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.startsWith(UZ_PREFIX)) {
      digits = digits.slice(UZ_PREFIX.length);
    }
    return digits.slice(0, LOCAL_DIGITS);
  }

  function formatUzPhone(value) {
    const digits = getLocalDigits(value);
    let formatted = '+998';
    if (digits.length > 0) formatted += ' ' + digits.slice(0, 2);
    if (digits.length > 2) formatted += '-' + digits.slice(2, 5);
    if (digits.length > 5) formatted += '-' + digits.slice(5, 9);
    return formatted;
  }

  function phoneMessage(count) {
    if (count <= 0) {
      return 'У вас не заполнен номер телефона. Введите 9 цифр после +998.';
    }
    const missing = LOCAL_DIGITS - count;
    if (missing === 1) {
      return 'У вас не заполнена 1 цифра в номере телефона. Введите 9 цифр после +998.';
    }
    if (missing > 1 && missing < 5) {
      return 'У вас не заполнено ' + missing + ' цифры в номере телефона. Введите 9 цифр после +998.';
    }
    return 'У вас не заполнено ' + missing + ' цифр в номере телефона. Введите 9 цифр после +998.';
  }

  function validatePhoneInput(input) {
    if (!input) return true;
    const local = getLocalDigits(input.value);
    if (local.length !== LOCAL_DIGITS) {
      alert(phoneMessage(local.length));
      input.focus();
      return false;
    }
    input.value = formatUzPhone(input.value);
    return true;
  }

  function startTimer(duration) {
    if (timerStarted) return;
    timerStarted = true;
    let remaining = duration;
    const display = document.getElementById('timer');
    timerInterval = setInterval(function () {
      const minutes = Math.floor(remaining / 60);
      const seconds = remaining % 60;
      if (display) {
        display.textContent = String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
      }
      remaining -= 1;
      if (remaining < 0) {
        clearInterval(timerInterval);
        timerInterval = null;
      }
    }, 1000);
  }

  window.scrollToGame = function () {
    const doorContainer = document.getElementById('door-container');
    const orderForm = document.getElementById('order-form');
    if (doorContainer && doorContainer.style.display !== 'none') {
      doorContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (orderForm) {
      orderForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  window.handleGiftClick = function (element) {
    if (gameFinished || !element || element.classList.contains('opened')) return;

    gameFinished = true;
    element.classList.add('opened');
    element.innerHTML = giftOpenSvg + '<div class="gift-label win show">70%</div>';

    document.querySelectorAll('.gift-box:not(.opened)').forEach(function (box) {
      box.style.opacity = '0.35';
      box.style.pointerEvents = 'none';
    });

    setTimeout(function () {
      alert('Табриклаймиз! Сиз 70% чегирма ютдингиз!');
      const doorContainer = document.getElementById('door-container');
      if (doorContainer) doorContainer.style.display = 'none';

      const orderForm = document.getElementById('order-form');
      if (orderForm) {
        orderForm.classList.add('show');
        orderForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      startTimer(600);
    }, 250);
  };

  window.submitOrder = function () {
    const nameEl = document.getElementById('user-name');
    const ageEl = document.getElementById('user-age');
    const cityEl = document.getElementById('user-city');
    const phoneEl = document.getElementById('user-phone');
    const submitBtn = document.querySelector('#order-form .order-button');

    const name = nameEl ? nameEl.value.trim() : '';
    const age = ageEl ? ageEl.value.trim() : '';
    const city = cityEl ? cityEl.value.trim() : '';
    const phone = phoneEl ? phoneEl.value.trim() : '';

    if (!name || !age || !city || !phone) {
      alert('Илтимос, маълумотларни тўлдиринг!');
      return;
    }

    if (!validatePhoneInput(phoneEl)) {
      return;
    }

    const line = document.body.dataset.line || '';
    const ageNum = parseInt(age, 10);

    if (submitBtn) submitBtn.disabled = true;

    fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name,
        age: Number.isNaN(ageNum) ? age : ageNum,
        city: city,
        phone: formatUzPhone(phone),
        line: line
      })
    })
      .then(function (response) {
        if (!response.ok) {
          throw new Error('request_failed');
        }
        const timerBox = document.querySelector('.timer-box');
        if (timerBox) timerBox.classList.add('hidden');
        if (timerInterval) {
          clearInterval(timerInterval);
          timerInterval = null;
        }
        const orderFormEl = document.getElementById('order-form');
        if (orderFormEl) orderFormEl.classList.add('hidden-form');
        alert('Раҳмат! Буюртмангиз қабул қилинди.');
      })
      .catch(function () {
        if (submitBtn) submitBtn.disabled = false;
        alert('Хатолик юз берди (Telegram API).');
      });
  };

  function init() {
    const marathonEl = document.getElementById('marathon-text');
    if (marathonEl) {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      const pad = function (n) { return n < 10 ? '0' + n : String(n); };
      const dateStr = pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear();
      marathonEl.textContent = 'Марафон ' + dateStr + ' йилгача (шу кун ҳам киради) узайтирилди!';
    }

    document.querySelectorAll('input[type="tel"]').forEach(function (input) {
      input.setAttribute('inputmode', 'numeric');
      input.setAttribute('autocomplete', 'tel');
      if (!input.value) input.value = '+998';
      const applyFormat = function () {
        input.value = formatUzPhone(input.value);
      };
      input.addEventListener('input', applyFormat);
      input.addEventListener('paste', function () {
        setTimeout(applyFormat, 0);
      });
      if (input.value && input.value !== '+998') {
        applyFormat();
      }
    });

    const cityInput = document.getElementById('user-city');
    if (cityInput) {
      cityInput.addEventListener('input', function () {
        cityInput.classList.add('falling');
        setTimeout(function () { cityInput.classList.remove('falling'); }, 400);
      });
    }

    const chestBtn = document.getElementById('floating-chest-btn');
    const doorContainer = document.getElementById('door-container');
    if (chestBtn && doorContainer) {
      window.addEventListener(
        'scroll',
        function () {
          const rect = doorContainer.getBoundingClientRect();
          if (rect.top < window.innerHeight - 100) {
            chestBtn.style.opacity = '0';
            chestBtn.style.pointerEvents = 'none';
          } else {
            chestBtn.style.opacity = '1';
            chestBtn.style.pointerEvents = 'auto';
          }
        },
        { passive: true }
      );
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
