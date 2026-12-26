(function () {
  var form = document.getElementById('loginForm');
  var roleInput = document.getElementById('role');
  var usernameInput = document.getElementById('username');
  var passwordInput = document.getElementById('password');
  var errorEl = document.getElementById('loginError');
  var submitBtn = document.getElementById('loginBtn');

  function showError(message) {
    errorEl.textContent = message || '';
    errorEl.style.display = message ? 'block' : 'none';
  }

  function setLoading(isLoading) {
    submitBtn.disabled = isLoading;
    submitBtn.textContent = isLoading ? 'Tekshirilmoqda...' : 'Tizimga kirish';
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    showError('');

    var payload = {
      role: roleInput.value,
      username: usernameInput.value.trim(),
      password: passwordInput.value
    };

    if (!payload.username || !payload.password) {
      showError("Iltimos, ID va parolni kiriting.");
      return;
    }

    setLoading(true);
    try {
      var res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        showError(data.error || "Kirishda xatolik yuz berdi.");
        return;
      }
      window.location.href = data.redirect || '/';
    } catch (err) {
      showError("Server bilan bog'lanib bo'lmadi.");
    } finally {
      setLoading(false);
    }
  });

  [roleInput, usernameInput, passwordInput].forEach(function (input) {
    input.addEventListener('input', function () { showError(''); });
    input.addEventListener('change', function () { showError(''); });
  });
})();
