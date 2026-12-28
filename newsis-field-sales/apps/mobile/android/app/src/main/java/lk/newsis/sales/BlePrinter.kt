package lk.newsis.sales

import android.annotation.SuppressLint
import android.bluetooth.*
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.content.Context
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

@SuppressLint("MissingPermission") // Checked in FieldSalesPlugin before discovery or printing.
internal object BlePrinter {
    private fun uuid(short: String) = UUID.fromString("0000$short-0000-1000-8000-00805f9b34fb")
    private val profiles = listOf(
        uuid("18f0") to uuid("2af1"), uuid("ff00") to uuid("ff02"),
        uuid("ffe0") to uuid("ffe1"), uuid("fff0") to uuid("fff2"),
        uuid("ae30") to uuid("ae01"),
        UUID.fromString("6e400001-b5a3-f393-e0a9-e50e24dcca9e") to
            UUID.fromString("6e400002-b5a3-f393-e0a9-e50e24dcca9e")
    )

    private fun adapter(context: Context) =
        context.getSystemService(BluetoothManager::class.java)?.adapter?.takeIf { it.isEnabled }
            ?: throw FieldError("Enable Bluetooth before using the printer.")

    fun scan(context: Context): JSONObject {
        val bluetooth = adapter(context)
        val scanner = bluetooth.bluetoothLeScanner ?: throw FieldError("BLE scanning is unavailable.")
        val found = ConcurrentHashMap<String,String>()
        for (device in bluetooth.bondedDevices) {
            if (device.type == BluetoothDevice.DEVICE_TYPE_LE || device.type == BluetoothDevice.DEVICE_TYPE_DUAL)
                found[device.address] = device.name ?: "Paired BLE device"
        }
        val failed = CountDownLatch(1)
        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                if (!result.isConnectable) return
                val record = result.scanRecord
                val name = record?.deviceName ?: runCatching { result.device.name }.getOrNull()
                val known = record?.serviceUuids?.any { id -> profiles.any { it.first == id.uuid } } == true
                if (known || !name.isNullOrBlank()) found[result.device.address] = name ?: "BLE device"
            }
            override fun onScanFailed(errorCode: Int) { failed.countDown() }
        }
        scanner.startScan(callback)
        try {
            if (failed.await(6,TimeUnit.SECONDS) && found.isEmpty())
                throw FieldError("BLE scan failed. Wait a moment and try again.")
        } finally { scanner.stopScan(callback) }
        val printers = JSONArray()
        for ((address, name) in found.entries.sortedBy { it.value }) {
            printers.put(JSONObject().put("address","BLE:$address").put("name",name))
        }
        return JSONObject().put("printers",printers)
    }

    // Exactly one operation in flight. A disconnect, timeout or failed write ends the job.
    private class Link : BluetoothGattCallback() {
        private val negotiated = CountDownLatch(1)
        @Volatile private var payload = 20
        override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
            if (status == BluetoothGatt.GATT_SUCCESS) payload = (mtu - 3).coerceIn(20,182)
            negotiated.countDown()
        }
        fun packetSize(gatt: BluetoothGatt): Int {
            if (!gatt.requestMtu(185)) return 20
            return if (negotiated.await(2,TimeUnit.SECONDS)) payload else 20
        }
        private val events = LinkedBlockingQueue<String>()
        fun await(event: String) {
            if (events.poll(12,TimeUnit.SECONDS) != event)
                throw FieldError("BLE printer unavailable. Check for a partial receipt before retrying.")
        }
        override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
            events.offer(if (status == BluetoothGatt.GATT_SUCCESS && newState == BluetoothProfile.STATE_CONNECTED)
                "connected" else "failed")
        }
        override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
            events.offer(if (status == BluetoothGatt.GATT_SUCCESS) "services" else "failed")
        }
        override fun onCharacteristicWrite(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
            events.offer(if (status == BluetoothGatt.GATT_SUCCESS) "written" else "failed")
        }
    }

    @Suppress("DEPRECATION")
    fun send(context: Context, request: JSONObject) {
        val address = request.getString("address").removePrefix("BLE:")
        val device = adapter(context).getRemoteDevice(address)
        val link = Link()
        val gatt = device.connectGatt(context,false,link,BluetoothDevice.TRANSPORT_LE)
            ?: throw FieldError("Unable to connect to the BLE printer.")
        try {
            link.await("connected")
            if (!gatt.discoverServices()) throw FieldError("BLE service discovery failed.")
            link.await("services")
            val acknowledged = BluetoothGattCharacteristic.PROPERTY_WRITE
            val writable = acknowledged or BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE
            val rx = profiles.firstNotNullOfOrNull { (service, characteristic) ->
                gatt.getService(service)?.getCharacteristic(characteristic)?.takeIf { it.properties and writable != 0 }
            } ?: throw FieldError("Unsupported BLE printer. Try Bluetooth Classic.")
            val mode = if (rx.properties and acknowledged != 0) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
            val packetSize = link.packetSize(gatt)
            val stream = object : OutputStream() {
                override fun write(value: Int) = write(byteArrayOf(value.toByte()),0,1)
                override fun write(data: ByteArray, off: Int, len: Int) {
                    for (i in off until off+len step packetSize) {
                        val packet = data.copyOfRange(i,minOf(i+packetSize,off+len))
                        val accepted = if (Build.VERSION.SDK_INT >= 33) {
                            gatt.writeCharacteristic(rx,packet,mode) == BluetoothStatusCodes.SUCCESS
                        } else {
                            rx.writeType = mode
                            rx.value = packet
                            gatt.writeCharacteristic(rx)
                        }
                        if (!accepted) throw FieldError("BLE print interrupted. Check the paper before retrying.")
                        link.await("written")
                        if (mode == BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE) Thread.sleep(12)
                    }
                }
            }
            Receipt.write(context,request,stream)
        } finally {
            try { gatt.disconnect() } finally { gatt.close() }
        }
    }
}
