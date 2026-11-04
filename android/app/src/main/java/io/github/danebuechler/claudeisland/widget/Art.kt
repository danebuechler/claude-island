package io.github.danebuechler.claudeisland.widget

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import kotlin.math.max
import kotlin.math.min
import kotlin.random.Random

/**
 * The widgets' pictures, drawn with android.graphics so every launcher shows
 * them the same: the Claude Island robots, the night meadow, and the
 * "Island Glass" look (a clear tile with a thin white frame and thin,
 * wide-spaced type, matched to a photo-collage home screen).
 */
object Art {
    const val NIGHT = 0xFF11131E.toInt()
    const val CARD = 0xFF1A1D2B.toInt()
    const val ORANGE = 0xFFD97757.toInt()
    const val LAVENDER = 0xFFB594E6.toInt()
    const val AMBER = 0xFFF5B545.toInt()
    const val GREEN = 0xFF6EC878.toInt()
    const val TEAL = 0xFF2BB59A.toInt()
    private const val EYE = 0xFF1C1C1F.toInt()
    private const val GRASS = 0xFF3F8F44.toInt()
    private const val GRASS_LIGHT = 0xFF5DB862.toInt()
    private const val GRASS_DARK = 0xFF2B6630.toInt()

    /** The holiday look: snow, pines, snowflakes and Santa hats. */
    @Volatile var holiday = true

    private val thin: Typeface = Typeface.create("sans-serif-thin", Typeface.NORMAL)
    private val light: Typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
    private val regular: Typeface = Typeface.create("sans-serif", Typeface.NORMAL)
    private val medium: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    private val serif: Typeface = Typeface.create(Typeface.SERIF, Typeface.NORMAL)

    fun stateWord(state: String) = when (state) {
        "working" -> "Working"; "waiting" -> "Needs you"; "done" -> "Done"; else -> "Ready"
    }

    fun stateColor(state: String) = when (state) {
        "working" -> ORANGE; "waiting" -> AMBER; "done" -> GREEN; else -> 0xFFA9ADC0.toInt()
    }

    // ---- the robot (robot.js), one still frame ---------------------------

    /** Draws the robot in a box of [size] px with its top-left at x, y. */
    fun robot(c: Canvas, x: Float, y: Float, size: Float, body: Int, state: String, glow: Boolean = true, santa: Boolean = true) {
        c.save()
        c.translate(x, y)
        c.scale(size / 26f, size / 26f)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        if (glow && (state == "working" || state == "waiting")) {
            val g = if (state == "waiting") AMBER else 0xFFFFA373.toInt()
            p.shader = RadialGradient(13f, 13f, 13f, intArrayOf(withAlpha(g, 0.5f), withAlpha(g, 0f)), null, Shader.TileMode.CLAMP)
            c.drawCircle(13f, 13f, 13f, p)
            p.shader = null
        }
        p.color = body
        c.drawRoundRect(RectF(2.2f, 13.2f, 5.4f, 17.8f), 1.5f, 1.5f, p)
        c.drawRoundRect(RectF(20.6f, 13.2f, 23.8f, 17.8f), 1.5f, 1.5f, p)
        c.drawRoundRect(RectF(5.5f, 5f, 20.5f, 20f), 4.2f, 4.2f, p)
        p.color = EYE
        if (state == "done") {
            p.style = Paint.Style.STROKE
            p.strokeWidth = 1.5f
            p.strokeCap = Paint.Cap.ROUND
            for (ex in listOf(10f, 16f)) {
                c.drawPath(Path().apply { moveTo(ex - 1.6f, 12.6f); lineTo(ex, 11f); lineTo(ex + 1.6f, 12.6f) }, p)
            }
            p.style = Paint.Style.FILL
        } else {
            c.drawCircle(10f, 12f, 1.7f, p)
            c.drawCircle(16f, 12f, 1.7f, p)
        }
        if (santa && holiday) santaHat(c)
        if (state == "waiting") {
            p.color = AMBER
            c.drawRoundRect(RectF(12.2f, -1.5f, 13.8f, 2.1f), 0.8f, 0.8f, p)
            c.drawCircle(13f, 3.3f, 0.85f, p)
        }
        c.restore()
    }

    /** The Santa hat from robot.js: red cap flopping right, white fur band and pom-pom. */
    private fun santaHat(c: Canvas) {
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = 0xFFD42A2E.toInt()
        c.drawPath(Path().apply {
            moveTo(6.0f, 6.0f)
            cubicTo(6.6f, 2.2f, 10.5f, 0.6f, 14.6f, 0.9f)
            cubicTo(18.2f, 1.1f, 20.6f, 1.9f, 21.6f, 3.6f)
            cubicTo(20.0f, 3.2f, 18.6f, 3.6f, 18.9f, 6.0f)
            close()
        }, p)
        p.color = 0xFF9E171F.toInt()
        c.drawPath(Path().apply {
            moveTo(15.0f, 1.4f)
            cubicTo(18.0f, 1.6f, 20.2f, 2.4f, 21.2f, 3.5f)
            cubicTo(19.6f, 3.0f, 18.0f, 3.2f, 17.6f, 4.6f)
            cubicTo(17.0f, 3.0f, 16.2f, 2.0f, 15.0f, 1.4f)
            close()
        }, p)
        p.color = 0xFFF7F7F2.toInt()
        c.drawRoundRect(RectF(4.9f, 4.8f, 21.1f, 7.7f), 1.4f, 1.4f, p)
        c.drawCircle(22.2f, 4.2f, 1.7f, p)
    }

    // ---- the night meadow -----------------------------------------------

    private fun sky(c: Canvas, r: RectF, density: Float, stars: Int = 26) {
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.shader = LinearGradient(0f, r.top, 0f, r.bottom, 0xFF0B0D18.toInt(), 0xFF1B2450.toInt(), Shader.TileMode.CLAMP)
        c.drawRect(r, p)
        p.shader = null
        val rnd = Random(7)
        repeat(stars) {
            p.color = withAlpha(0xFFFFFFFF.toInt(), 0.45f + rnd.nextFloat() * 0.5f)
            val s = (if (rnd.nextFloat() > 0.85f) 3f else 2f) * density
            val x = r.left + rnd.nextFloat() * r.width()
            val y = r.top + rnd.nextFloat() * (r.height() * 0.72f)
            c.drawRect(x, y, x + s, y + s, p)
        }
    }

    /** Pixel grass along y (its top), with flowers; [white] for Island Glass. */
    private fun grass(c: Canvas, left: Float, right: Float, y: Float, density: Float, white: Boolean = false, depth: Float = 0f) {
        if (white) return whiteGrass(c, left, right, y, density)
        if (holiday) return snowGround(c, left, right, y, density, depth)
        val px = 2.5f * density
        val p = Paint()
        if (!white && depth > 0) {
            p.color = GRASS_DARK
            c.drawRect(left, y, right, y + depth, p)
        }
        var x = left
        var i = 0
        val flowers = intArrayOf(0xFFFF8A80.toInt(), 0xFFFFE07A.toInt(), LAVENDER, 0xFFFFFFFF.toInt())
        while (x < right) {
            val r = Random(i * 31 + 7)
            val blade = (1 + r.nextInt(3)) * px
            p.color = if (white) withAlpha(0xFFFFFFFF.toInt(), if (r.nextBoolean()) 0.9f else 0.55f)
            else if (r.nextBoolean()) GRASS else GRASS_LIGHT
            c.drawRect(x, y - blade, min(x + px, right), y + if (white) px * 0.6f else px, p)
            if (!white && r.nextInt(13) == 0 && x + 3 * px < right) {
                p.color = flowers[r.nextInt(flowers.size)]
                c.drawRect(x - px, y - 5 * px, x + 2 * px, y - 4 * px, p)
                c.drawRect(x, y - 6 * px, x + px, y - 3 * px, p)
            }
            x += px
            i++
        }
    }

    /** Winter ground: snow with drifts, a few frosted blades and little snowy pines. */
    private fun snowGround(c: Canvas, left: Float, right: Float, y: Float, d: Float, depth: Float, pines: Boolean = true) {
        val px = 2.5f * d
        val p = Paint()
        p.color = 0xFFDCE6F5.toInt()
        c.drawRect(left, y, right, y + max(depth, px), p)
        p.color = 0xFFF7F9FF.toInt()
        c.drawRect(left, y, right, y + px * 0.5f, p)
        var x = left
        var i = 0
        while (x < right) {
            val r = Random(i * 29 + 5)
            if (r.nextFloat() > 0.6f) { p.color = 0xFFF7F9FF.toInt(); c.drawRect(x, y - px, x + px * (2 + r.nextInt(3)), y, p) }
            else if (r.nextFloat() > 0.85f) { p.color = GRASS_LIGHT; c.drawRect(x, y - 2 * px, x + px, y, p) }
            if (pines && r.nextInt(16) == 0 && x + 3 * px < right) pine(c, x, y, px, 4 + r.nextInt(2))
            x += px
            i++
        }
    }

    private fun pine(c: Canvas, x: Float, y: Float, px: Float, tiers: Int) {
        val p = Paint()
        p.color = 0xFF5C3D26.toInt()
        c.drawRect(x, y - px, x + px, y, p)
        for (k in 0 until tiers) {
            val half = (tiers - k) / 2
            p.color = if (k % 2 == 0) 0xFF1F5C38.toInt() else 0xFF2E7547.toInt()
            c.drawRect(x - half * px, y - px * (k + 2), x + (half + 1) * px, y - px * (k + 1), p)
        }
        p.color = 0xFFF7F9FF.toInt()
        c.drawRect(x, y - px * (tiers + 2), x + px, y - px * (tiers + 1), p)
    }

    /** Still snowflakes for a widget (widgets can't animate). */
    private fun flakes(c: Canvas, w: Int, h: Int, d: Float, bottom: Float, seed: Int) {
        if (!holiday) return
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val n = (w * h / (d * d * 900)).toInt().coerceIn(6, 60)
        val r = Random(seed)
        repeat(n) {
            val big = r.nextFloat() > 0.75f
            p.color = if (big) 0xF2FFFFFF.toInt() else 0xB3FFFFFF.toInt()
            val s = (if (big) 2.2f else 1.4f) * d
            val x = r.nextFloat() * w
            val y = r.nextFloat() * bottom
            c.drawRect(x, y, x + s, y + s, p)
        }
    }

    /** Island Glass's grass: a thin white ground line with fine blades of varied height. */
    private fun whiteGrass(c: Canvas, left: Float, right: Float, y: Float, d: Float) {
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = 0xE6FFFFFF.toInt()
        p.setShadowLayer(2 * d, 0f, 0.5f * d, 0x40000000)
        c.drawRect(left, y, right, y + 1.4f * d, p)
        var x = left + 1.5f * d
        var i = 0
        while (x < right - 1.5f * d) {
            val r = Random(i * 17 + 3)
            val blade = (1.2f + r.nextFloat() * 3.8f) * d
            p.color = withAlpha(0xFFFFFFFF.toInt(), 0.5f + r.nextFloat() * 0.45f)
            c.drawRect(x, y - blade, x + 1.1f * d, y, p)
            x += (2.2f + r.nextFloat() * 1.8f) * d
            i++
        }
    }

    private fun canvasFor(w: Int, h: Int): Pair<Bitmap, Canvas> {
        val b = Bitmap.createBitmap(max(w, 1), max(h, 1), Bitmap.Config.ARGB_8888)
        return b to Canvas(b)
    }

    private fun clipCard(c: Canvas, r: RectF, radius: Float) {
        c.clipPath(Path().apply { addRoundRect(r, radius, radius, Path.Direction.CW) })
    }

    private fun text(
        c: Canvas, s: String, x: Float, y: Float, size: Float, color: Int, face: Typeface,
        spacing: Float = 0f, align: Paint.Align = Paint.Align.LEFT, shadow: Boolean = false, maxWidth: Float = 0f,
    ) {
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.textSize = size
        p.color = color
        p.typeface = face
        p.letterSpacing = spacing
        p.textAlign = align
        if (shadow) p.setShadowLayer(size * 0.18f, 0f, size * 0.05f, 0x66000000)
        var t = s
        if (maxWidth > 0) while (t.length > 1 && p.measureText(t) > maxWidth) t = t.dropLast(2) + "…"
        c.drawText(t, x, y, p)
    }

    // ---- 1. Your team ------------------------------------------------------

    fun team(w: Int, h: Int, d: Float, data: WidgetData, hero: Int, mate: Int): Bitmap {
        val (b, c) = canvasFor(w, h)
        val r = RectF(0f, 0f, w.toFloat(), h.toFloat())
        clipCard(c, r, 24 * d)
        c.drawColor(NIGHT)
        flakes(c, w, h, d, h.toFloat(), 5)
        val pad = 16 * d
        text(c, "Your team", pad, pad + 13 * d, 13 * d, 0xFFA9ADC0.toInt(), regular)
        text(c, status(data), w - pad, pad + 13 * d, 11 * d, 0xFFA9ADC0.toInt(), regular, align = Paint.Align.RIGHT)
        val rows = data.sessions.take(max(1, ((h - pad * 2 - 24 * d) / (40 * d)).toInt()))
        if (!data.paired || rows.isEmpty()) {
            text(c, if (!data.paired) "Open Claude Island to pair" else "No sessions in the last 30 minutes",
                pad, pad + 48 * d, 14 * d, 0xFFFFFFFF.toInt(), regular, maxWidth = w - 2 * pad)
            robot(c, w - pad - 44 * d, h - pad - 40 * d, 44 * d, hero, "idle", false)
            return b
        }
        rows.forEachIndexed { i, (name, state) ->
            val y = pad + 30 * d + i * 40 * d
            robot(c, pad - 2 * d, y, 34 * d, if (i % 2 == 0) hero else mate, state, false)
            text(c, name, pad + 42 * d, y + 15 * d, 14 * d, 0xFFFFFFFF.toInt(), medium, maxWidth = w - pad * 2 - 60 * d)
            text(c, stateWord(state), pad + 42 * d, y + 31 * d, 12 * d, stateColor(state), regular)
            val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = stateColor(state) }
            c.drawCircle(w - pad - 4 * d, y + 18 * d, 4 * d, dot)
        }
        return b
    }

    // ---- 2. Status (small) -------------------------------------------------

    fun status(w: Int, h: Int, d: Float, data: WidgetData, hero: Int, mate: Int): Bitmap {
        val (b, c) = canvasFor(w, h)
        val r = RectF(0f, 0f, w.toFloat(), h.toFloat())
        clipCard(c, r, 24 * d)
        sky(c, r, d, 18)
        val ground = h - 18 * d
        flakes(c, w, h, d, ground, 3)
        grass(c, 0f, w.toFloat(), ground, d, depth = h - ground)
        val size = min(w * 0.42f, h * 0.42f)
        robot(c, w - size - 10 * d - size * 0.62f, ground - size * 0.85f, size * 0.8f, mate, "idle", false)
        robot(c, w - size - 6 * d, ground - size * 0.92f, size, hero, data.mood)
        val pad = 14 * d
        text(c, "Claude", pad, pad + 16 * d, 15 * d, 0xFFFFFFFF.toInt(), serif)
        text(c, stateWord(data.mood), pad, pad + 36 * d, 16 * d, stateColor(data.mood), medium)
        val sub = when {
            !data.paired -> "Not paired"
            data.waiting > 0 -> "${data.waiting} waiting for you"
            data.sessions.isNotEmpty() -> data.sessions.first().first
            else -> status(data)
        }
        text(c, sub, pad, pad + 52 * d, 11 * d, 0xCCFFFFFF.toInt(), regular, maxWidth = w - 2 * pad)
        return b
    }

    // ---- 3. Plan usage -----------------------------------------------------

    fun usage(w: Int, h: Int, d: Float, data: WidgetData): Bitmap {
        val (b, c) = canvasFor(w, h)
        val r = RectF(0f, 0f, w.toFloat(), h.toFloat())
        clipCard(c, r, 24 * d)
        c.drawColor(NIGHT)
        flakes(c, w, h, d, h.toFloat(), 7)
        val pad = 16 * d
        text(c, "Claude", pad, pad + 14 * d, 15 * d, 0xFFFFFFFF.toInt(), serif)
        text(c, "Plan usage", w - pad, pad + 14 * d, 11 * d, 0xFFA9ADC0.toInt(), regular, align = Paint.Align.RIGHT)
        val gap = (h - pad * 2 - 22 * d) / 2
        bar(c, "5 hours", data.sessionPct, TEAL, pad, pad + 22 * d + gap * 0.55f, w - pad, d)
        bar(c, "Week", data.weekPct, ORANGE, pad, pad + 22 * d + gap * 1.55f, w - pad, d)
        return b
    }

    private fun bar(c: Canvas, label: String, pct: Int?, color: Int, left: Float, y: Float, right: Float, d: Float) {
        text(c, label, left, y, 12 * d, 0xFFECEDF3.toInt(), regular)
        text(c, pct?.let { "$it%" } ?: "–", right, y, 12 * d, 0xFFECEDF3.toInt(), medium, align = Paint.Align.RIGHT)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val top = y + 7 * d
        p.color = 0xFF2A2E40.toInt()
        c.drawRoundRect(RectF(left, top, right, top + 6 * d), 3 * d, 3 * d, p)
        if (pct != null && pct > 0) {
            p.color = color
            c.drawRoundRect(RectF(left, top, left + (right - left) * pct / 100f, top + 6 * d), 3 * d, 3 * d, p)
        }
    }

    // ---- 4. Island Glass (matched to the home screen) ----------------------

    /**
     * A clear tile with a thin white frame like the home screen's white
     * gutters, thin wide-spaced uppercase type like its clock, thin white
     * bars, and the robots on a line of white pixel grass. Orange is the
     * accent, as on the clock.
     */
    fun glass(w: Int, h: Int, d: Float, data: WidgetData, hero: Int, mate: Int): Bitmap {
        val (b, c) = canvasFor(w, h)
        val inset = 1.5f * d
        val r = RectF(inset, inset, w - inset, h - inset)
        val radius = 26 * d
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = 0x40000000 // light smoke so white text reads over any photo
        c.drawRoundRect(r, radius, radius, p)
        p.style = Paint.Style.STROKE
        p.strokeWidth = 2 * d
        p.color = 0xE6FFFFFF.toInt()
        c.drawRoundRect(r, radius, radius, p)
        p.style = Paint.Style.FILL

        val white = 0xFFFFFFFF.toInt()
        val soft = 0xCCFFFFFF.toInt()
        val pad = 20 * d
        text(c, "CLAUDE ISLAND", pad, pad + 10 * d, 10 * d, soft, light, spacing = 0.32f, shadow = true)
        // Connection: a small dot, orange while Claude needs you.
        val right = w - pad
        val label = if (!data.paired) "NOT PAIRED" else if (data.online) data.host.uppercase() else "OFFLINE"
        text(c, label, right, pad + 10 * d, 10 * d, soft, light, spacing = 0.32f, align = Paint.Align.RIGHT, shadow = true,
            maxWidth = w * 0.45f)

        // The big word, thin and wide like the clock.
        val word = stateWord(data.mood).uppercase()
        val big = min(34 * d, (w * 0.55f) / (word.length * 0.95f))
        text(c, word, pad - 1 * d, pad + 22 * d + big, big, if (data.mood == "waiting") ORANGE else white, thin, spacing = 0.12f, shadow = true)
        val detail = when {
            !data.paired -> "OPEN THE APP TO PAIR"
            data.waiting > 0 -> "${data.waiting} WAITING FOR YOU"
            data.sessions.isNotEmpty() -> data.sessions.first().first.uppercase() +
                if (data.sessions.size > 1) "  +${data.sessions.size - 1}" else ""
            else -> "NO ACTIVE SESSIONS"
        }
        text(c, detail, pad, pad + 40 * d + big, 11 * d, soft, light, spacing = 0.25f, shadow = true, maxWidth = w * 0.55f)

        // Thin white bars like the clock's, labelled in the same type.
        val barTop = h - pad - 26 * d
        val barRight = w * 0.56f
        thinBar(c, "5H", data.sessionPct, pad, barTop, barRight, d)
        thinBar(c, "WK", data.weekPct, pad, barTop + 16 * d, barRight, d)

        // The robots on a line of white pixel grass, bottom right.
        val ground = h - pad + 2 * d
        grass(c, w * 0.6f, w - pad, ground, d, white = true)
        val size = min(h * 0.36f, w * 0.17f)
        robot(c, w - pad - size * 2.05f, ground - size * 0.82f, size * 0.86f, mate, "idle", false)
        robot(c, w - pad - size * 1.02f, ground - size * 0.9f, size, hero, data.mood)
        return b
    }

    // ---- 5. Island Lock (matched to a One UI lock screen) ------------------
    // A dark capsule like the lock screen's own widgets, light-blue arc
    // gauges like its battery ring (5-hour and weekly usage), Claude's state
    // in the clock's light blue, and the robots.

    const val LOCK_BLUE = 0xFFA6D8F5.toInt()

    /** Settings → Widgets: the lock widget's background (dark, glass, clear) and ring colour. */
    @Volatile var lockStyle = "dark"
    @Volatile var ring = LOCK_BLUE
    private val lockAlpha get() = when (lockStyle) { "glass" -> 0.45f; "clear" -> 0f; else -> 0.85f }
    private val lockTrack get() = if (lockStyle == "dark") 0xFF3A4652.toInt() else 0x66FFFFFF

    fun lock(w: Int, h: Int, d: Float, data: WidgetData, hero: Int, mate: Int): Bitmap {
        if (w > h * 1.8f) return lockWide(w, h, d, data, hero, mate)
        val (b, c) = canvasFor(w, h)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = withAlpha(0xFF1B2026.toInt(), lockAlpha)
        val radius = min(min(w, h) * 0.22f, 26 * d)
        c.drawRoundRect(RectF(0f, 0f, w.toFloat(), h.toFloat()), radius, radius, p)

        // A column: robots, Claude's state, whether the laptop is reachable,
        // then the two usage rings side by side. Sized to the tile, never cut.
        val pad = min(w, h) * 0.09f
        val inner = w - 2 * pad
        val gap = pad * 0.6f
        val ring = min((inner - gap) / 2, (h - 2 * pad) * 0.4f)
        val bot = min(ring * 0.8f, (h - 2 * pad) * 0.24f)
        val word = Art.stateWord(data.mood)
        val big = fit(word, inner, min(20 * d, (h - 2 * pad) * 0.14f), medium)
        val sub = lockSub(data)
        val small = fit(sub, inner, min(11.5f * d, big * 0.72f), regular)
        val total = bot + gap + big + gap * 0.5f + small + gap * 1.3f + ring
        var y = (h - total) / 2

        val cx = w / 2f
        robot(c, cx - bot * 0.98f, y + bot * 0.1f, bot * 0.86f, mate, "idle", false)
        robot(c, cx - bot * 0.08f, y, bot, hero, data.mood)
        y += bot + gap + big * 0.8f
        text(c, word, cx, y, big, if (data.mood == "waiting") AMBER else this.ring, medium, align = Paint.Align.CENTER)
        y += big * 0.2f + gap * 0.5f + small * 0.85f
        text(c, sub, cx, y, small, 0xCCFFFFFF.toInt(), regular, align = Paint.Align.CENTER)
        y += small * 0.15f + gap * 1.3f + ring / 2
        gauge(c, cx - gap / 2 - ring / 2, y, ring, data.sessionPct, "5H", d)
        gauge(c, cx + gap / 2 + ring / 2, y, ring, data.weekPct, "WK", d)
        return b
    }

    // ---- 6. Island Lock square, Christmas edition (animated) -------------
    // The same facts (state, connection, 5H and WK rings) on a winter night:
    // a garland of twinkling lights, falling snow, a lit tree with a star and
    // the robots in Santa hats. Drawn as FRAMES pictures the widget flips.

    const val FRAMES = 12
    private val BULBS = intArrayOf(0xFFFF4D4D.toInt(), 0xFF4CD964.toInt(), 0xFFFFD54A.toInt(), 0xFF5AA9FF.toInt(), 0xFFFF8AD8.toInt())

    fun lockXmas(w: Int, h: Int, d: Float, data: WidgetData, hero: Int, mate: Int, f: Int): Bitmap {
        val (b, c) = canvasFor(w, h)
        val u = min(w, h) / 120f // one design dp
        val ox = (w - 120 * u) / 2 // centre the 120×120 design in the tile
        val oy = (h - 120 * u) / 2
        val r = RectF(0f, 0f, w.toFloat(), h.toFloat())
        val radius = min(w, h) * 0.22f
        clipCard(c, r, radius)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val sky = min(1f, lockAlpha * 1.08f)
        p.shader = LinearGradient(0f, 0f, 0f, h.toFloat(), withAlpha(0xFF0B0D18.toInt(), sky), withAlpha(0xFF1B2450.toInt(), sky), Shader.TileMode.CLAMP)
        c.drawRect(r, p)
        p.shader = null

        // Falling snow: every flake falls one tile height per loop, so the loop is seamless.
        val t = f / FRAMES.toFloat()
        val rnd = Random(11)
        repeat(34) {
            val big = rnd.nextFloat() > 0.7f
            val x0 = rnd.nextFloat() * w
            val y0 = rnd.nextFloat() * h
            val phase = rnd.nextFloat()
            val x = x0 + kotlin.math.sin((t + phase) * 2 * Math.PI).toFloat() * 3 * u
            val y = (y0 + t * h) % h
            p.color = if (big) 0xE6FFFFFF.toInt() else 0x99FFFFFF.toInt()
            val s = (if (big) 2.2f else 1.4f) * u
            c.drawRect(x, y, x + s, y + s, p)
        }

        garland(c, w.toFloat(), u, f)

        c.save()
        c.translate(ox, oy)
        // Claude's state and whether the laptop is reachable.
        val word = stateWord(data.mood)
        val big = fit(word, 100 * u, 16 * u, medium)
        text(c, word, 60 * u, 29 * u, big, if (data.mood == "waiting") AMBER else ring, medium, align = Paint.Align.CENTER, shadow = true)
        val sub = lockSub(data)
        text(c, sub, 60 * u, 41 * u, fit(sub, 100 * u, 10 * u, regular), 0xD9FFFFFF.toInt(), regular, align = Paint.Align.CENTER, shadow = true)
        // The usage rings.
        gauge(c, 40 * u, 64 * u, 36 * u, data.sessionPct, "5H", d)
        gauge(c, 80 * u, 64 * u, 36 * u, data.weekPct, "WK", d)
        c.restore()

        // The snowy ground across the whole tile, a lit tree and the robots.
        val ground = oy + 111 * u
        snowGround(c, 0f, w.toFloat(), ground, u, h - ground, pines = false)
        tree(c, ox + 19 * u, ground, 2 * u, f)
        val size = 18 * u
        robot(c, ox + 120 * u - 10 * u - size * 1.85f, ground - size * 0.78f, size * 0.86f, mate, "idle", false)
        robot(c, ox + 120 * u - 8 * u - size, ground - size * 0.86f, size, hero, data.mood)
        return b
    }

    /** A string of bulbs swagging along the top edge; about a third are dark each frame. */
    private fun garland(c: Canvas, w: Float, u: Float, f: Int) {
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val swags = 3
        val sag = 4 * u
        fun yAt(x: Float): Float {
            val k = (x / w * swags) % 1f
            return 3 * u + sag * kotlin.math.sin(k * Math.PI).toFloat()
        }
        p.style = Paint.Style.STROKE
        p.strokeWidth = 0.8f * u
        p.color = 0xFF2B3A2E.toInt()
        val wire = Path().apply {
            moveTo(0f, yAt(0f))
            var x = 0f
            while (x <= w) { lineTo(x, yAt(x)); x += u }
        }
        c.drawPath(wire, p)
        p.style = Paint.Style.FILL
        var i = 0
        var x = 5 * u
        while (x < w - 2 * u) {
            val color = BULBS[i % BULBS.size]
            val lit = (i * 7 + f) % 3 != 0
            bulb(c, x, yAt(x) + 2.2f * u, 1.6f * u, color, lit)
            x += 9 * u
            i++
        }
    }

    private fun bulb(c: Canvas, x: Float, y: Float, r: Float, color: Int, lit: Boolean) {
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        if (lit) {
            p.shader = RadialGradient(x, y, r * 3.2f, intArrayOf(withAlpha(color, 0.55f), withAlpha(color, 0f)), null, Shader.TileMode.CLAMP)
            c.drawCircle(x, y, r * 3.2f, p)
            p.shader = null
        }
        p.color = if (lit) color else dim(color)
        c.drawCircle(x, y, r, p)
        if (lit) {
            p.color = 0xCCFFFFFF.toInt()
            c.drawCircle(x - r * 0.35f, y - r * 0.35f, r * 0.35f, p)
        }
    }

    /** A pixel Christmas tree centred on x, standing on y: three snowy tiers, blinking bulbs, a star. */
    private fun tree(c: Canvas, x: Float, y: Float, px: Float, f: Int) {
        val p = Paint()
        p.color = 0xFF5C3D26.toInt()
        c.drawRect(x - px, y - 2 * px, x + px, y, p)
        val rows = mutableListOf<Int>() // half-width in pixels, top row first
        for (tier in 0..2) for (j in 0..3) rows.add(tier + j)
        val top = y - 2 * px - rows.size * px
        rows.forEachIndexed { k, half ->
            val ry = top + k * px
            p.color = if (k % 4 == 3) 0xFF1A4F30.toInt() else 0xFF22663B.toInt()
            c.drawRect(x - (half + 0.5f) * px, ry, x + (half + 0.5f) * px, ry + px, p)
            // Snow on the tips of each tier.
            if (k % 4 == 3) {
                p.color = 0xFFF7F9FF.toInt()
                c.drawRect(x - (half + 0.5f) * px, ry, x - (half - 0.5f) * px, ry + px * 0.5f, p)
                c.drawRect(x + (half - 0.5f) * px, ry, x + (half + 0.5f) * px, ry + px * 0.5f, p)
            }
        }
        // Bulbs on the branches, twinkling in turn.
        val spots = listOf(2 to -1, 4 to 1, 5 to -2, 7 to 2, 8 to -1, 9 to 3, 10 to -3, 11 to 0, 11 to 4, 6 to 0, 3 to 0, 9 to -4)
        spots.forEachIndexed { i, (row, col) ->
            val lit = (i * 5 + f) % 4 != 0
            bulb(c, x + col * px, top + row * px + px * 0.5f, px * 0.55f, BULBS[i % BULBS.size], lit)
        }
        // The star: a cross, with longer rays every other frame.
        val sy = top - px * 0.5f
        val gold = 0xFFFFD54A.toInt()
        val glow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = RadialGradient(x, sy, px * 3.5f, intArrayOf(withAlpha(gold, 0.6f), withAlpha(gold, 0f)), null, Shader.TileMode.CLAMP)
        }
        c.drawCircle(x, sy, px * 3.5f, glow)
        p.color = gold
        val ray = if (f % 2 == 0) 1.5f else 1f
        c.drawRect(x - px * 0.5f, sy - px * (0.5f + ray), x + px * 0.5f, sy + px * (0.5f + ray), p)
        c.drawRect(x - px * (0.5f + ray), sy - px * 0.5f, x + px * (0.5f + ray), sy + px * 0.5f, p)
        p.color = 0xFFFFFFFF.toInt()
        c.drawRect(x - px * 0.25f, sy - px * 0.25f, x + px * 0.25f, sy + px * 0.25f, p)
    }

    private fun dim(color: Int): Int {
        val r = (color shr 16 and 0xFF) * 35 / 100
        val g = (color shr 8 and 0xFF) * 35 / 100
        val b = (color and 0xFF) * 35 / 100
        return (0xFF shl 24) or (r shl 16) or (g shl 8) or b
    }

    /** Whether it's working at all: reachable, waiting on you, or offline. */
    private fun lockSub(data: WidgetData) = when {
        !data.paired -> "Not paired"
        !data.online -> "Offline"
        data.waiting > 0 -> "${data.waiting} waiting"
        else -> "Online"
    }

    /** The largest size up to [max] at which [s] fits [width], so nothing is cut short. */
    private fun fit(s: String, width: Float, max: Float, face: Typeface): Float {
        val p = Paint().apply { typeface = face; textSize = max }
        val m = p.measureText(s)
        return if (m <= width) max else max * width / m
    }

    /** The wide capsule, for a tile stretched sideways. */
    private fun lockWide(w: Int, h: Int, d: Float, data: WidgetData, hero: Int, mate: Int): Bitmap {
        val (b, c) = canvasFor(w, h)
        val r = RectF(0f, 0f, w.toFloat(), h.toFloat())
        val radius = min(h / 2f, 30 * d)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = withAlpha(0xFF1B2026.toInt(), lockAlpha)
        c.drawRoundRect(r, radius, radius, p)

        val pad = 12 * d
        val ring = min(h - 2 * pad, 56 * d)
        val cy = h / 2f
        gauge(c, pad + ring / 2, cy, ring, data.sessionPct, "5H", d)
        gauge(c, pad * 1.6f + ring * 1.5f, cy, ring, data.weekPct, "WK", d)

        val tx = pad * 2.4f + ring * 2
        val robots = min(h * 0.62f, 44 * d)
        val textRight = w - pad - robots * 1.9f
        val word = Art.stateWord(data.mood)
        val big = fit(word, textRight - tx, min(22 * d, h * 0.3f), medium)
        text(c, word, tx, cy - 1 * d, big, if (data.mood == "waiting") AMBER else this.ring, medium)
        val sub = lockSub(data)
        text(c, sub, tx, cy + big * 0.85f, fit(sub, textRight - tx, 11.5f * d, regular), 0xCCFFFFFF.toInt(), regular)

        val ground = cy + robots * 0.5f
        robot(c, w - pad - robots * 1.85f, ground - robots * 0.9f, robots * 0.86f, mate, "idle", false)
        robot(c, w - pad - robots, ground - robots, robots, hero, data.mood)
        return b
    }

    /** A ring gauge like the lock screen's battery ring: 270° arc, label, number. */
    private fun gauge(c: Canvas, cx: Float, cy: Float, size: Float, pct: Int?, label: String, d: Float) {
        val stroke = size * 0.11f
        val oval = RectF(cx - size / 2 + stroke / 2, cy - size / 2 + stroke / 2, cx + size / 2 - stroke / 2, cy + size / 2 - stroke / 2)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke
            strokeCap = Paint.Cap.ROUND
        }
        p.color = lockTrack
        c.drawArc(oval, 135f, 270f, false, p)
        if (pct != null && pct > 0) {
            p.color = if (pct >= 80) AMBER else ring
            c.drawArc(oval, 135f, 270f * pct.coerceIn(0, 100) / 100f, false, p)
        }
        val shadow = lockStyle != "dark" // keeps the numbers readable over the wallpaper
        text(c, label, cx, cy - size * 0.02f, size * 0.2f, ring, medium, align = Paint.Align.CENTER, shadow = shadow)
        text(c, pct?.toString() ?: "–", cx, cy + size * 0.27f, size * 0.24f, 0xFFFFFFFF.toInt(), regular, align = Paint.Align.CENTER, shadow = shadow)
    }

    private fun thinBar(c: Canvas, label: String, pct: Int?, left: Float, y: Float, right: Float, d: Float) {
        text(c, label, left, y + 3.5f * d, 9 * d, 0xCCFFFFFF.toInt(), light, spacing = 0.3f, shadow = true)
        val x0 = left + 26 * d
        val x1 = right - 34 * d
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = 0x55FFFFFF
        c.drawRect(x0, y, x1, y + 1.5f * d, p)
        if (pct != null) {
            p.color = if (pct >= 80) ORANGE else 0xFFFFFFFF.toInt()
            c.drawRect(x0, y - 0.5f * d, x0 + (x1 - x0) * pct / 100f, y + 2f * d, p)
        }
        text(c, pct?.let { "$it%" } ?: "–", right, y + 3.5f * d, 9 * d, 0xCCFFFFFF.toInt(), light, spacing = 0.2f,
            align = Paint.Align.RIGHT, shadow = true)
    }

    private fun status(data: WidgetData) = when {
        !data.paired -> "Not paired"
        data.online -> data.host
        else -> "Offline"
    }

    private fun withAlpha(color: Int, a: Float) = (color and 0x00FFFFFF) or ((a.coerceIn(0f, 1f) * 255).toInt() shl 24)
}
