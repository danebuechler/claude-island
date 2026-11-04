package io.github.danebuechler.claudeisland.net

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import javax.net.ssl.SNIHostName
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * A small HTTP/1.1 client that picks the network route itself: IPv4
 * addresses first, IPv6 only if those fail. Some mobile networks have an
 * IPv6 path to Cloudflare that silently hangs, and Android's built-in
 * client then never gets through. TLS is the system's, with SNI and
 * hostname verification ("HTTPS" endpoint identification), exactly as
 * strict as before. Blocking: call from a background thread.
 */
object Http {
    class Response(val code: Int, val body: String)

    private const val CONNECT_MS = 4000

    fun request(
        method: String,
        url: String,
        headers: Map<String, String> = emptyMap(),
        body: ByteArray? = null,
        timeoutMs: Int = 15000,
    ): Response {
        val u = URL(url)
        val https = u.protocol == "https"
        require(https || u.protocol == "http") { "Unsupported URL" }
        val host = u.host
        val port = if (u.port > 0) u.port else if (https) 443 else 80
        val addresses = InetAddress.getAllByName(host).sortedBy { if (it is Inet4Address) 0 else 1 }
        var last: IOException? = null
        for (addr in addresses) {
            val raw = Socket()
            try {
                raw.connect(InetSocketAddress(addr, port), CONNECT_MS)
            } catch (e: IOException) {
                raw.close()
                last = e
                continue // try the next address
            }
            raw.soTimeout = timeoutMs
            val socket: Socket = if (https) {
                val ssl = (SSLSocketFactory.getDefault() as SSLSocketFactory)
                    .createSocket(raw, host, port, true) as SSLSocket
                ssl.sslParameters = ssl.sslParameters.apply {
                    serverNames = listOf(SNIHostName(host))
                    endpointIdentificationAlgorithm = "HTTPS" // check the certificate is for this host
                }
                ssl.startHandshake()
                ssl
            } else raw
            socket.use { return exchange(it, method, u, host, port, headers, body) }
        }
        throw last ?: IOException("No address for $host")
    }

    private fun exchange(s: Socket, method: String, u: URL, host: String, port: Int,
                         headers: Map<String, String>, body: ByteArray?): Response {
        val path = (u.path.ifEmpty { "/" }) + (u.query?.let { "?$it" } ?: "")
        val sb = StringBuilder()
        sb.append("$method $path HTTP/1.1\r\n")
        sb.append("Host: ").append(if (port == 443 || port == 80) host else "$host:$port").append("\r\n")
        sb.append("Connection: close\r\n")
        sb.append("Accept-Encoding: identity\r\n")
        sb.append("User-Agent: ClaudeIsland-Android/1\r\n")
        for ((k, v) in headers) {
            require(!k.contains('\n') && !v.contains('\n') && !k.contains('\r') && !v.contains('\r'))
            sb.append(k).append(": ").append(v).append("\r\n")
        }
        if (body != null) sb.append("Content-Length: ").append(body.size).append("\r\n")
        sb.append("\r\n")
        val out = s.getOutputStream()
        out.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
        if (body != null) out.write(body)
        out.flush()

        val input = BufferedInputStream(s.getInputStream())
        val status = readLine(input) ?: throw IOException("No response")
        val code = status.split(' ').getOrNull(1)?.toIntOrNull() ?: throw IOException("Bad response")
        var length = -1
        var chunked = false
        while (true) {
            val line = readLine(input) ?: break
            if (line.isEmpty()) break
            val i = line.indexOf(':')
            if (i <= 0) continue
            val name = line.substring(0, i).trim().lowercase()
            val value = line.substring(i + 1).trim()
            if (name == "content-length") length = value.toIntOrNull() ?: -1
            if (name == "transfer-encoding" && value.lowercase().contains("chunked")) chunked = true
        }
        val bytes = when {
            chunked -> readChunked(input)
            length >= 0 -> readExactly(input, length)
            else -> input.readBytes()
        }
        return Response(code, String(bytes, Charsets.UTF_8))
    }

    private fun readLine(input: InputStream): String? {
        val buf = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b < 0) return if (buf.size() == 0) null else buf.toString("ISO-8859-1")
            if (b == '\n'.code) return buf.toString("ISO-8859-1").trimEnd('\r')
            buf.write(b)
            if (buf.size() > 16384) throw IOException("Header line too long")
        }
    }

    private fun readExactly(input: InputStream, n: Int): ByteArray {
        if (n > 8 * 1024 * 1024) throw IOException("Response too large")
        val out = ByteArray(n)
        var off = 0
        while (off < n) {
            val r = input.read(out, off, n - off)
            if (r < 0) throw IOException("Response cut short")
            off += r
        }
        return out
    }

    private fun readChunked(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        while (true) {
            val size = readLine(input)?.substringBefore(';')?.trim()?.toIntOrNull(16) ?: throw IOException("Bad chunk")
            if (size == 0) {
                while (readLine(input)?.isNotEmpty() == true) { /* trailers */ }
                return out.toByteArray()
            }
            out.write(readExactly(input, size))
            readLine(input) // the CRLF after each chunk
            if (out.size() > 8 * 1024 * 1024) throw IOException("Response too large")
        }
    }
}
