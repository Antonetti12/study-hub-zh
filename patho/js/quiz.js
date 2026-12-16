(function () {
  function $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }

  function initQuiz(data) {
    if (!data) {
      var node = document.getElementById("quiz-data");
      if (node) data = JSON.parse(node.textContent);
    }
    if (!data || !data.questions) return;
    window.__QUIZ__ = data;

    var form = document.getElementById("quiz-form");
    var results = document.getElementById("results");
    if (!form) return;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      grade(data, form, results);
    });

    var retry = document.getElementById("quiz-retry");
    if (retry) {
      retry.addEventListener("click", function () {
        resetQuiz(form, results);
      });
    }
  }

  function asIndexList(value) {
    if (Array.isArray(value) && value.length) {
      return value.map(Number).filter(function (n) { return !isNaN(n); }).sort(function (a, b) { return a - b; });
    }
    return null;
  }

  function setsEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function selectedIndices(form, i) {
    return $$( "input[name='q" + i + "']:checked", form ).map(function (el) {
      return Number(el.value);
    }).sort(function (a, b) { return a - b; });
  }

  function normalizeText(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9\s+]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function keywordHit(answer, keywords) {
    var text = normalizeText(answer);
    if (!text) return false;
    return (keywords || []).some(function (kw) {
      return text.indexOf(normalizeText(kw)) !== -1;
    });
  }

  function isOfficial(q) {
    return q.answerKnown === true && (
      typeof q.correctIndex === "number" || (asIndexList(q.correctIndices) || []).length
    );
  }

  function isVerified(q) {
    if (isOfficial(q)) return false;
    if (typeof q.suggestedIndex === "number") return true;
    if ((asIndexList(q.suggestedIndices) || []).length) return true;
    if ((q.acceptedKeywords && q.acceptedKeywords.length) || (q.kind === "short_answer" && q.suggestedLabel)) return true;
    return false;
  }

  function keySet(q) {
    if (isOfficial(q)) {
      return asIndexList(q.correctIndices) || (typeof q.correctIndex === "number" ? [q.correctIndex] : null);
    }
    return asIndexList(q.suggestedIndices) || (typeof q.suggestedIndex === "number" ? [q.suggestedIndex] : null);
  }

  function answerLabel(q) {
    if (isOfficial(q)) return q.correctLabel || "";
    return q.suggestedLabel || "";
  }

  function rationaleText(q) {
    return q.suggestedRationale || q.rationale || "";
  }

  function markOptions(card, correct, chosen) {
    (correct || []).forEach(function (idx) {
      var el = card.querySelector('.opt[data-index="' + idx + '"]');
      if (el) el.classList.add("is-correct");
    });
    (chosen || []).forEach(function (idx) {
      if ((correct || []).indexOf(idx) === -1) {
        var el = card.querySelector('.opt[data-index="' + idx + '"]');
        if (el) el.classList.add("is-chosen-wrong");
      }
    });
  }

  function rationaleFigure(im) {
    var fig = document.createElement("figure");
    fig.className = "q-fig";
    var img = document.createElement("img");
    img.src = "../" + im.f; img.alt = im.t; img.loading = "lazy"; img.width = im.w; img.height = im.h;
    fig.appendChild(img);
    var cap = document.createElement("figcaption");
    function link(text, href) { var a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener"; a.textContent = text; return a; }
    cap.appendChild(document.createTextNode("图片：\u201c" + im.t + "\u201d，作者 " + im.a + ", "));
    cap.appendChild(link(im.l, im.lu));
    cap.appendChild(document.createTextNode(", via "));
    cap.appendChild(link("Wikimedia Commons", im.s));
    cap.appendChild(document.createTextNode(". " + im.m + " "));
    cap.appendChild(link("全部图片来源", "../credits/index.html"));
    fig.appendChild(cap);
    return fig;
  }

  function feedbackEl(ok, official, label, rationale, wrong, q) {
    var fb = document.createElement("div");
    fb.className = "q-feedback " + (ok ? "ok" : "bad");
    var title = document.createElement("div");
    if (ok) {
      title.textContent = official ? "Correct" : "正确（已核实答案）";
    } else if (official) {
      title.textContent = "错误。官方答案：" + (label || "");
    } else {
      title.textContent = "错误。已核实答案：" + (label || "");
    }
    fb.appendChild(title);
    if (wrong && rationale) {
      var why = document.createElement("p");
      why.className = "why";
      why.textContent = rationale;
      fb.appendChild(why);
      if (q && q.rationaleImage) fb.appendChild(rationaleFigure(q.rationaleImage));
    }
    return fb;
  }

  function grade(data, form, results) {
    var officialN = 0, verifiedN = 0, correct = 0, answered = 0, skipped = 0;

    data.questions.forEach(function (q, i) {
      var card = document.getElementById("q-" + i);
      if (!card) return;
      card.classList.remove("correct", "incorrect", "unscored");
      $$(".opt", card).forEach(function (el) {
        el.classList.remove("is-correct", "is-chosen-wrong");
      });
      var old = card.querySelector(".q-feedback");
      if (old) old.remove();

      var chosen = selectedIndices(form, i);
      var textAns = form.querySelector('textarea[name="q' + i + '"]');
      var textVal = textAns ? textAns.value.trim() : "";
      if (chosen.length || textVal) answered += 1;

      var official = isOfficial(q);
      var verified = isVerified(q);
      var keys = keySet(q);
      var label = answerLabel(q);
      var rationale = rationaleText(q);

      if (official) officialN += 1;
      else if (verified) verifiedN += 1;

      var ok = false;
      var gradeable = official || verified;

      if (q.kind === "short_answer" && verified) {
        var kws = q.acceptedKeywords && q.acceptedKeywords.length ? q.acceptedKeywords : [q.suggestedLabel];
        ok = keywordHit(textVal, kws);
      } else if (keys && keys.length) {
        ok = setsEqual(chosen, keys);
        markOptions(card, keys, chosen);
      } else {
        skipped += 1;
        card.classList.add("unscored");
        var na = document.createElement("div");
        na.className = "q-feedback na";
        na.textContent = "此题在原始资料中不完整，不计分。";
        card.appendChild(na);
        return;
      }

      if (ok) {
        correct += 1;
        card.classList.add("correct");
        card.appendChild(feedbackEl(true, official, label, rationale, false, q));
      } else {
        card.classList.add("incorrect");
        card.appendChild(feedbackEl(false, official, label, rationale, true, q));
      }
    });

    results.hidden = false;
    var gradeable = officialN + verifiedN;
    var pct = gradeable ? Math.round((correct / gradeable) * 100) : null;
    var html = "<h2>结果</h2>";
    if (gradeable) {
      html += "<div class=\"score\">" + correct + " / " + gradeable + "</div>";
      html += "<p>" + pct + "% — 所有有官方答案或已核实答案的题目都计入此得分。</p>";
      if (officialN && verifiedN) {
        html += "<p>" + officialN + " 道官方答案题，" + verifiedN + " 道已核实答案题。</p>";
      } else if (officialN) {
        html += "<p>按官方答案评分。</p>";
      } else {
        html += "<p>按已核实答案评分（不是教师的答案）。</p>";
      }
    } else {
      html += "<div class=\"score\">练习</div>";
      html += "<p>此测试没有可评分的题目，因此不计算得分。</p>";
    }
    html += "<p>你回答了 " + answered + " / " + data.questions.length + " 题。</p>";
    if (skipped) {
      html += "<p>" + skipped + " 道不完整的题未计分。</p>";
    }
    results.innerHTML = html;
    results.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetQuiz(form, results) {
    form.reset();
    $$(".q-card").forEach(function (card) {
      card.classList.remove("correct", "incorrect", "unscored");
      $$(".opt", card).forEach(function (el) {
        el.classList.remove("is-correct", "is-chosen-wrong");
      });
      var fb = card.querySelector(".q-feedback");
      if (fb) fb.remove();
    });
    results.hidden = true;
    results.innerHTML = "";
    var first = document.querySelector(".q-card");
    if (first) first.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  window.initQuiz = initQuiz;
  window.__quizHelpers = { isOfficial: isOfficial, isVerified: isVerified, keySet: keySet, keywordHit: keywordHit, setsEqual: setsEqual, asIndexList: asIndexList };
  document.addEventListener("DOMContentLoaded", function () {
    if (window.QUIZ_DATA) initQuiz(window.QUIZ_DATA);
    else if (document.getElementById("quiz-data")) initQuiz();
  });
})();
