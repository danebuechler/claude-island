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
    private fun snowGround(c: Canvas, left: Float, right: Float, y: Float, d: Float, depth: Float) {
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
            if (r.nextInt(16) == 0 && x + 3 * px < right) pine(c, x, y, px, 4 + r.nextInt(2))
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

    // ---- 4b. Island Glass, clock edition ------------------------------------
    // The clock row itself is live text in the layout (widget_glass.xml);
    // these draw its strokes and the Claude section under it. Column centres
    // match the row: 16dp padding, four equal columns.

    private fun columnX(w: Int, d: Float, i: Int): Float {
        val pad = 10 * d // the row's padding in widget_glass.xml
        return pad + (w - 2 * pad) * (i + 0.5f) / 4f
    }

    private fun strokePaint(d: Float, color: Int = 0xFFFFFFFF.toInt()) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        this.color = color
        strokeWidth = 2.4f * d
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.BUTT
        setShadowLayer(3 * d, 0f, d * 0.5f, 0x40000000)
    }

    /** Above the row: a line across (filled to the battery level) with ticks down to each figure. */
    fun glassTop(w: Int, h: Int, d: Float, battery: Int?): Bitmap {
        val (b, c) = canvasFor(w, h)
        val y = 3 * d
        val x0 = columnX(w, d, 0) - 26 * d
        val x1 = columnX(w, d, 3) + 22 * d
        c.drawLine(x0, y, x1, y, strokePaint(d, 0x55FFFFFF))
        val level = (battery ?: 100).coerceIn(0, 100)
        c.drawLine(x0, y, x0 + (x1 - x0) * level / 100f, y, strokePaint(d, if (level <= 15) ORANGE else 0xFFFFFFFF.toInt()))
        val p = strokePaint(d)
        for (i in 0..3) {
            val x = columnX(w, d, i)
            c.drawLine(x, y, x, h.toFloat(), p)
            if (i == 2) c.drawLine(x + 12 * d, y, x + 12 * d, h.toFloat(), p) // the clock's double stroke
        }
        return b
    }

    /** Below the row: ticks rising to the figures and the U under the temperature (orange while Claude needs you). */
    fun glassBottom(w: Int, h: Int, d: Float, waiting: Boolean): Bitmap {
        val (b, c) = canvasFor(w, h)
        val p = strokePaint(d)
        for (i in 0..2) {
            val x = columnX(w, d, i)
            c.drawLine(x, 0f, x, h - 6 * d, p)
        }
        val cx = columnX(w, d, 3)
        val r = min(18 * d, h - 5 * d)
        val u = Path().apply {
            moveTo(cx - r, 0f)
            lineTo(cx - r, h - 3 * d - r)
            arcTo(RectF(cx - r, h - 3 * d - 2 * r, cx + r, h - 3 * d), 180f, -180f)
            lineTo(cx + r, 0f)
        }
        c.drawPath(u, strokePaint(d, if (waiting) ORANGE else 0xFFFFFFFF.toInt()))
        return b
    }

    /** The Claude section: state in thin capitals, the project, thin usage bars, robots on white grass. */
    fun glassPanel(w: Int, h: Int, d: Float, data: WidgetData, hero: Int, mate: Int): Bitmap {
        val (b, c) = canvasFor(w, h)
        val white = 0xFFFFFFFF.toInt()
        val soft = 0xCCFFFFFF.toInt()
        val pad = 20 * d
        val top = 10 * d
        val label = when {
            !data.paired -> "CLAUDE · NOT PAIRED"
            !data.online -> "CLAUDE · OFFLINE"
            data.sessionPct != null -> "CLAUDE · 5H ${data.sessionPct}% · WK ${data.weekPct ?: "–"}%"
            else -> "CLAUDE · ${data.host.uppercase()}"
        }
        text(c, label, pad, top + 10 * d, 9.5f * d, soft, light, spacing = 0.26f, shadow = true, maxWidth = w - 2 * pad)
        val word = Art.stateWord(data.mood).uppercase()
        val big = min(26 * d, (w * 0.5f) / (word.length * 0.95f))
        text(c, word, pad - d, top + 16 * d + big, big, if (data.mood == "waiting") ORANGE else white, thin, spacing = 0.14f, shadow = true)
        val detail = when {
            !data.paired -> "OPEN THE APP TO PAIR"
            data.waiting > 0 -> "${data.waiting} WAITING FOR YOU"
            data.sessions.isNotEmpty() -> data.sessions.first().first.uppercase() +
                if (data.sessions.size > 1) "  +${data.sessions.size - 1}" else ""
            else -> "NO ACTIVE SESSIONS"
        }
        // Usage is in the label above; a tall widget also gets thin bars.
        val barY = top + 46 * d + big
        text(c, detail, pad, top + 31 * d + big, 9.5f * d, soft, light, spacing = 0.24f, shadow = true, maxWidth = w * 0.56f)
        if (barY + 18 * d < h) {
            thinBar(c, "5H", data.sessionPct, pad, barY, w * 0.56f, d)
            thinBar(c, "WK", data.weekPct, pad, barY + 13 * d, w * 0.56f, d)
        }
        val ground = h - 8 * d
        flakes(c, w, h, d, ground - 2 * d, 11)
        grass(c, w * 0.6f, w - pad, ground, d, white = true)
        val size = min(h * 0.42f, w * 0.15f)
        robot(c, w - pad - size * 2.05f, ground - size * 0.82f, size * 0.86f, mate, "idle", false)
        robot(c, w - pad - size * 1.02f, ground - size * 0.9f, size, hero, data.mood)
        return b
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
