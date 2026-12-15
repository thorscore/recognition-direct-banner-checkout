(() => {
  const script = document.querySelector('script[data-rd-dry-erase-minimum]');
  if (!script) return;
  const message = script.dataset.minimumMessage;
  if (!message) return;
  const init = () => {
    for (const form of document.querySelectorAll('form')) {
      if (form.elements.product_handle?.value !== 'dry-erase-magnet') continue;
      const width = form.elements.width;
      const height = form.elements.height;
      const units = form.elements.units;
      if (!width || !height || !units || form.dataset.rdDryEraseMinimumReady) continue;
      form.dataset.rdDryEraseMinimumReady = 'true';
      const hint = document.createElement('p');
      hint.id = 'rd-dry-erase-minimum-' + (form.id || 'form');
      hint.className = 'rd-note';
      hint.textContent = message;
      hint.setAttribute('aria-live', 'polite');
      const sizeGrid = width.closest('.rd-grid');
      if (sizeGrid) sizeGrid.before(hint);
      else width.parentElement.after(hint);
      for (const field of [width, height]) {
        field.step = 'any';
        field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), hint.id].filter(Boolean).join(' '));
      }
      const validate = () => {
        const minimums = { feet: 0.5, inches: 6, cm: 15.24, mm: 152.4 };
        const minimum = minimums[units.value];
        let valid = true;
        for (const field of [width, height]) {
          if (minimum !== undefined) field.min = String(minimum);
          if (Number(field.value) < minimum && Number(field.value) >= minimum - 1e-10) field.value = String(minimum);
          const invalid = minimum === undefined || !Number.isFinite(Number(field.value)) || Number(field.value) < minimum - 1e-10;
          field.setCustomValidity(invalid ? message : '');
          if (invalid) field.setAttribute('aria-invalid', 'true');
          else field.removeAttribute('aria-invalid');
          valid = valid && !invalid;
        }
        return valid;
      };
      form.addEventListener('input', validate, true);
      form.addEventListener('change', validate, true);
      form.addEventListener('submit', (event) => {
        if (validate()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        form.reportValidity();
      }, true);
      validate();
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
