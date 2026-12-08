<?php
// Store settings, 20% BG VAT and a fixed Read/Write REST key (fake, local only).
WC_Install::install();

$options = array(
	'woocommerce_default_country'    => 'BG',
	'woocommerce_currency'           => 'EUR',
	'woocommerce_calc_taxes'         => 'yes',
	'woocommerce_prices_include_tax' => 'yes',
	'woocommerce_tax_based_on'       => 'base',
);
foreach ( $options as $name => $value ) {
	update_option( $name, $value );
}

if ( ! WC_Tax::get_rates_for_tax_class( '' ) ) {
	WC_Tax::_insert_tax_rate(
		array(
			'tax_rate_country'  => 'BG',
			'tax_rate'          => '20.0000',
			'tax_rate_name'     => 'VAT',
			'tax_rate_priority' => 1,
			'tax_rate_shipping' => 1,
		)
	);
}

global $wpdb;
$table  = $wpdb->prefix . 'woocommerce_api_keys';
$key    = 'ck_' . str_repeat( '0', 40 );
$secret = 'cs_' . str_repeat( '1', 40 );
$wpdb->delete( $table, array( 'description' => 'storeos-local' ) );
$inserted = $wpdb->insert(
	$table,
	array(
		'user_id'         => 1,
		'description'     => 'storeos-local',
		'permissions'     => 'read_write',
		'consumer_key'    => wc_api_hash( $key ),
		'consumer_secret' => $secret,
		'truncated_key'   => substr( $key, -7 ),
	)
);
if ( ! $inserted ) {
	WP_CLI::error( 'Could not create the REST API key: ' . $wpdb->last_error );
}
WP_CLI::success( "Store ready: http://localhost:8889  key: $key  secret: $secret" );
