package vn.documentarchive.document;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Streams bytes to clamd with the INSTREAM command. An unreachable scanner never reports a file clean. */
@Component
public class ClamAvScanner {
    private final String host;
    private final int port;

    public ClamAvScanner(@Value("${archive.scanner.host}") String host, @Value("${archive.scanner.port}") int port) {
        this.host = host;
        this.port = port;
    }

    /** @return true when clamd found malware. */
    public boolean infected(byte[] bytes) throws IOException {
        try (var socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), 3000);
            socket.setSoTimeout(30_000);
            var output = new DataOutputStream(socket.getOutputStream());
            output.write("zINSTREAM\0".getBytes(StandardCharsets.US_ASCII));
            for (int offset = 0; offset < bytes.length; offset += 8192) {
                int count = Math.min(8192, bytes.length - offset);
                output.writeInt(count);
                output.write(bytes, offset, count);
            }
            output.writeInt(0);
            output.flush();
            var answer = new ByteArrayOutputStream();
            var input = socket.getInputStream();
            for (int value; (value = input.read()) != -1; ) {
                if (value == 0 || value == '\n') break;
                if (answer.size() > 4096) throw new IOException("Scanner response too long");
                answer.write(value);
            }
            String result = answer.toString(StandardCharsets.US_ASCII).trim();
            if (result.endsWith(": OK")) return false;
            if (result.endsWith(" FOUND")) return true;
            throw new IOException("Scanner returned no verdict: " + result);
        }
    }
}
