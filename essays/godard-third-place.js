(() => {
    const theme = document.querySelector(".theme-toggle");
    const toc = document.getElementById("toc");
    const translation = document.querySelector(".lang-btn:not(.active)");

    function updateTheme(dark) {
        document.body.classList.toggle("dark-mode", dark);
        theme.setAttribute("aria-pressed", String(dark));
    }

    theme.addEventListener("click", () => {
        const dark = !document.body.classList.contains("dark-mode");
        updateTheme(dark);
        localStorage.setItem("theme", dark ? "dark" : "light");
    });

    document.querySelector(".toc-toggle").addEventListener("click", () => toc.showModal());
    toc.addEventListener("click", event => {
        if (event.target.closest("a, button") || event.clientX < toc.getBoundingClientRect().left) {
            toc.close();
        }
    });

    function matchSection() {
        translation.hash = location.hash;
    }

    window.addEventListener("hashchange", matchSection);
    matchSection();
    updateTheme(localStorage.getItem("theme") === "dark");
})();
